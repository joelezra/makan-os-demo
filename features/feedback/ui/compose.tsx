import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ChoiceField, Done, Form, GlassSheet, MarkupCanvas, MediaPreview, Stack, Text, TextAreaField, command, fieldProblem, newCommandId, uploadMedia, type Markup, type SignedIn } from '@makan/command-center/kit';
import type { Market } from '@makan/contracts/client';
import { FEEDBACK_KINDS, type FeedbackKind, type MediaSlot } from '../domain/values.ts';
import { contextNow } from './context.ts';
import type { Recorded } from './record.ts';
import { t } from './strings.ts';

/** What the person captured: a picture to mark up, a screen recording, or a picture with a voice note. */
export type Capture =
  | { readonly kind: 'snip'; readonly picture: HTMLCanvasElement }
  | { readonly kind: 'screen'; readonly recording: Recorded }
  | { readonly kind: 'voice'; readonly picture: HTMLCanvasElement; readonly recording: Recorded };

type Sending = { readonly state: 'editing' } | { readonly state: 'sending' } | { readonly state: 'failed'; readonly why: 'failed' | 'tooLarge' | 'off' } | { readonly state: 'sent' };

const MARKUP_LABELS = {
  tools: t.annotate.tools,
  colours: t.annotate.colours,
  undo: t.annotate.undo,
  redo: t.annotate.redo,
  typeHere: t.annotate.typeHere,
  canvas: t.annotate.canvas,
  tool: { pen: t.annotate.pen, highlighter: t.annotate.highlighter, box: t.annotate.box, ellipse: t.annotate.ellipse, arrow: t.annotate.arrow, text: t.annotate.text },
  colour: t.annotate.colourNames,
};

/**
 * Where an item is finished, in the kit's glass sheet: the capture (marked
 * up, or played back), the kind, the words, Send. The media go up first
 * (each upload checked by the cloud), then `give feedback` with their ids and
 * the context read at that moment; one command id per sheet, so a retry
 * never sends the item twice.
 */
export function Compose({ capture, staff, market, onClose }: { readonly capture: Capture; readonly staff: SignedIn; readonly market: Market | null; readonly onClose: () => void }) {
  const markup = useRef<Markup | null>(null);
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [description, setDescription] = useState('');
  const [missing, setMissing] = useState(false);
  const [sending, setSending] = useState<Sending>({ state: 'editing' });
  const commandId = useMemo(() => newCommandId(), []);
  const recordingUrl = useMemo(() => (capture.kind === 'snip' ? null : URL.createObjectURL(capture.recording.blob)), [capture]);

  useEffect(
    () => () => {
      if (recordingUrl !== null) URL.revokeObjectURL(recordingUrl);
    },
    [recordingUrl],
  );

  const send = async () => {
    if (description.trim() === '') {
      setMissing(true);
      return;
    }
    setSending({ state: 'sending' });
    try {
      const media: { mediaId: string; slot: MediaSlot; contentType: string; bytes: number; seconds: number | null }[] = [];
      const put = async (slot: MediaSlot, blob: Blob, seconds: number | null) => {
        const stored = await uploadMedia(staff.groupId, 'feedback', slot, blob);
        if (!stored.ok) throw new Error(stored.status === 413 ? 'tooLarge' : 'failed');
        media.push({ mediaId: stored.mediaId, slot, contentType: stored.contentType, bytes: stored.bytes, seconds });
      };
      if (capture.kind !== 'screen' && markup.current !== null) await put('screenshot', await markup.current.png(), null);
      if (capture.kind !== 'snip') await put(capture.kind === 'screen' ? 'recording' : 'voice', capture.recording.blob, capture.recording.seconds);
      const answer = await command(staff.groupId, 'feedback', 'give-feedback', { kind, description: description.trim(), media, context: contextNow(staff, market) }, commandId);
      setSending(answer.outcome === 'accepted' ? { state: 'sent' } : { state: 'failed', why: answer.outcome === 'refused' ? 'off' : 'failed' });
    } catch (error) {
      setSending({ state: 'failed', why: error instanceof Error && error.message === 'tooLarge' ? 'tooLarge' : 'failed' });
    }
  };

  const busy = sending.state === 'sending';
  const media =
    sending.state === 'sent' ? undefined : capture.kind === 'screen' ? (
      recordingUrl === null ? undefined : (
        <MediaPreview kind="video" src={recordingUrl} label={t.compose.preview} />
      )
    ) : (
      <Stack gap="tight">
        <MarkupCanvas
          base={capture.picture}
          labels={MARKUP_LABELS}
          bind={(next) => {
            markup.current = next;
          }}
        />
        {capture.kind === 'voice' && recordingUrl !== null && <MediaPreview kind="audio" src={recordingUrl} label={t.record.voiceNote} />}
      </Stack>
    );

  return (
    <GlassSheet title={t.compose.title} closeLabel={t.compose.close} busy={busy} onClose={onClose} {...(media !== undefined && { media })}>
      {sending.state === 'sent' ? (
        <Done title={t.compose.sent} lines={[{ text: t.compose.sentLead }]}>
          <Button onClick={onClose} autoFocus>
            {t.compose.close}
          </Button>
        </Done>
      ) : (
        <Form
          onSubmit={() => void send()}
          submit={t.compose.send}
          busy={busy}
          busyLabel={t.compose.sending}
          failure={sending.state === 'failed' ? t.compose[sending.why] : undefined}
          also={
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              {t.compose.discard}
            </Button>
          }
        >
          <ChoiceField legend={t.compose.kind} look="chips" value={kind} onValue={setKind} options={FEEDBACK_KINDS.map((value) => ({ value, label: t.kinds[value] }))} />
          <TextAreaField
            label={t.compose.description}
            hint={t.compose.descriptionHint}
            rows={4}
            required
            value={description}
            autoFocus={capture.kind === 'screen'}
            error={missing ? fieldProblem(t.compose.descriptionNeeded) : undefined}
            onChange={(event) => {
              setDescription(event.target.value);
              if (event.target.value.trim() !== '') setMissing(false);
            }}
          />
          <Text tone="caption">{t.compose.context}</Text>
        </Form>
      )}
    </GlassSheet>
  );
}
