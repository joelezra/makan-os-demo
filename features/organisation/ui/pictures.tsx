import { useCallback, useEffect, useState } from 'react';
import { Facts, Lines, Loading, Notice, PictureField, Screen, Section, SignedOut, Stack, Unanswered, command, currentStaff, mediaSlots, newCommandId, publicMediaUrl, reader, rowsOf, sayNoAnswer, toSignIn, uploadMedia, type MediaSlotView, type PageProps, type SignedIn } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { ORGANISATION, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const organisation = reader<typeof feature>(ORGANISATION.feature);

/** The words for a content type a slot takes. */
const FORMAT_NAMES: Readonly<Record<string, string>> = { 'image/png': 'PNG', 'image/webp': 'WebP', 'image/jpeg': 'JPEG' };
const formatsOf = (slot: MediaSlotView) => slot.types.map((type) => FORMAT_NAMES[type] ?? type).join(', ');
const largestOf = (slot: MediaSlotView) => t.pictures.kilobytes(Math.floor(slot.maxBytes / 1024));
const keyOf = (slot: { readonly feature: string; readonly slot: string }) => `${slot.feature}/${slot.slot}`;

interface Loaded {
  readonly staff: SignedIn;
  readonly slots: readonly MediaSlotView[];
  /** The picture each slot shows now, by `<feature>/<slot>`: none for a slot never set or cleared. */
  readonly shown: ReadonlyMap<string, string | null>;
}

/** `/pictures` (routes.pictures): every single media slot, where it is used and the size it needs, with its picture and upload, change and remove. */
export default function PicturesPage({ groupId }: PageProps<typeof routes.pictures>) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string>();

  const load = useCallback(() => {
    Promise.all([currentStaff(), mediaSlots(), organisation.show(groupId, ORGANISATION.mediaSlots, { limit: 500 }).then(rowsOf)]).then(
      ([staff, slots, rows]) => {
        if (staff === null) throw new SignedOut();
        setLoaded({ staff, slots, shown: new Map(rows.map((row) => [keyOf(row), row.mediaId])) });
      },
      (error: unknown) => {
        if (error instanceof SignedOut) toSignIn();
        else setFailed(error instanceof Unanswered ? sayNoAnswer(error) : t.pictures.loadFailed);
      },
    );
  }, [groupId]);

  useEffect(load, [load]);

  return (
    <Screen kind="office" configures title={t.pictures.title} lead={t.pictures.lead} staff={{ groupId, who: loaded?.staff ?? null, outlet: null }}>
      {failed !== undefined && <Notice tone="error">{failed}</Notice>}
      {failed === undefined && loaded === null && <Loading label={t.pictures.loading} />}
      {loaded?.slots.length === 0 && <Notice tone="info">{t.pictures.none}</Notice>}
      {loaded !== null && (
        <Stack gap="loose">
          {loaded.slots.map((slot) => (
            <Slot key={keyOf(slot)} groupId={groupId} slot={slot} mediaId={loaded.shown.get(keyOf(slot)) ?? null} onSet={load} />
          ))}
        </Stack>
      )}
    </Screen>
  );
}

/** Why an upload or a save did not go through, in the owner's words. */
class Refused extends Error {}

/** One slot: where it is used, its size, formats and largest file, and its picture with upload, change and remove. */
function Slot({ groupId, slot, mediaId, onSet }: { readonly groupId: string; readonly slot: MediaSlotView; readonly mediaId: string | null; readonly onSet: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const needs = slot.size === null ? null : t.pictures.size(slot.size);

  const point = async (next: string | null) => {
    const outcome = await command(groupId, ORGANISATION.feature, ORGANISATION.setMediaSlot, { feature: slot.feature, slot: slot.slot, mediaId: next }, newCommandId());
    if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') throw new SignedOut();
    if (outcome.outcome !== 'accepted') throw new Error(outcome.outcome);
    onSet();
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setProblem(error instanceof Unanswered ? sayNoAnswer(error) : error instanceof Refused ? error.message : t.pictures.failed);
    } finally {
      setBusy(false);
    }
  };
  const pick = (file: File) => {
    if (!slot.types.includes(file.type)) {
      setProblem(t.pictures.wrongType(formatsOf(slot)));
      return;
    }
    if (file.size > slot.maxBytes) {
      setProblem(t.pictures.tooBig(largestOf(slot)));
      return;
    }
    void run(async () => {
      const uploaded = await uploadMedia(groupId, slot.feature, slot.slot, file);
      if (!uploaded.ok) {
        if (uploaded.status === 401 || uploaded.status === 403) throw new SignedOut();
        throw new Refused(uploaded.status === 422 && needs !== null ? t.pictures.wrongSize(needs) : uploaded.status === 413 ? t.pictures.tooBig(largestOf(slot)) : uploaded.status === 415 ? t.pictures.wrongType(formatsOf(slot)) : t.pictures.failed);
      }
      await point(uploaded.mediaId);
    });
  };

  return (
    <Section title={slot.title} testId={`slot-${keyOf(slot)}`}>
      <Stack>
        <Facts
          items={[
            { label: t.pictures.usedOn, value: <Lines items={slot.usedOn.map((place) => ({ key: place, text: place }))} /> },
            ...(needs === null ? [] : [{ label: t.pictures.needs, value: needs }]),
            { label: t.pictures.formats, value: formatsOf(slot) },
            { label: t.pictures.largest, value: largestOf(slot) },
          ]}
        />
        <PictureField
          label={t.pictures.picture}
          src={mediaId === null ? null : publicMediaUrl(groupId, slot.feature, slot.slot, mediaId)}
          accept={slot.types}
          {...(slot.size !== null && { aspect: slot.size.aspect })}
          pickLabel={mediaId === null ? t.pictures.pick : t.pictures.change}
          removeLabel={t.pictures.remove}
          busy={busy}
          busyLabel={t.pictures.uploading}
          {...(problem !== undefined && { error: problem })}
          onPick={pick}
          onRemove={() => void run(() => point(null))}
        />
      </Stack>
    </Section>
  );
}
