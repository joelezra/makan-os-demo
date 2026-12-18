import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button, Checkbox, Facts, MaskedValue, FieldGrid, Form, Lines, LinesField, Loading, Notice, Row, Screen, Section, SelectField, SignedOut, Stack, Text, TextField, Unanswered, command, currentStaff, fieldProblem, marketFormat, newCommandId, reader, rowsOf, sayNoAnswer, toSignIn, type MarketFormat, type PageProps, type Problem, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import { marketAt, marketOf } from '@makan/contracts/client';
import type { feature } from '../domain/index.ts';
import { ADDRESS_LINES_MOST, CONTACT_NUMBER_PATTERN, MSIC_CODE_PATTERN, MY_STATES, MY_STATE_CODES, OLD_SSM_NUMBER_PATTERN, ORGANISATION, POSTCODE_PATTERN, SSM_NUMBER_PATTERN, SST_NUMBER_PATTERN, canonicalOldSsmNumber, canonicalSsmNumber, legalEntityDates, legalEntityOn, outletLegalEntityFrom, sameValue, tinProblem, versionOn, type routes } from '../domain/values.ts';
import { openDayAt } from './dates.ts';
import { t } from './strings.ts';

const organisation = reader<typeof feature>(ORGANISATION.feature);

type LegalEntity = ShownRow<typeof feature, 'legal-entities'>;
type Outlet = ShownRow<typeof feature, 'outlets'>;
type Version = LegalEntity['versions'][number];
type Details = Version['values'];
type StateCode = (typeof MY_STATE_CODES)[number];

interface Phones {
  readonly contactNumbers: readonly { readonly from: string; readonly phone: string }[];
}

interface Loaded {
  readonly staff: SignedIn;
  readonly legalEntities: readonly LegalEntity[];
  readonly outlets: readonly Outlet[];
  readonly market: Outlet['market'];
}

interface Draft {
  readonly registeredName: string;
  readonly ssmNumber: string;
  readonly oldSsmNumber: string;
  readonly tin: string;
  readonly msicCode: string;
  readonly businessActivity: string;
  readonly contactNumber: string;
  readonly lines: readonly string[];
  readonly postcode: string;
  readonly city: string;
  readonly state: StateCode | '';
  readonly sst: boolean;
  readonly sstNumber: string;
  readonly sstFrom: string;
  readonly sstUntil: string;
}
type Field = Exclude<keyof Draft, 'sst'>;

const EMPTY: Draft = { registeredName: '', ssmNumber: '', oldSsmNumber: '', tin: '', msicCode: '', businessActivity: '', contactNumber: '', lines: [''], postcode: '', city: '', state: '', sst: false, sstNumber: '', sstFrom: '', sstUntil: '' };

function latestOf(legalEntity: LegalEntity): Details {
  const last = legalEntity.versions.at(-1);
  if (last === undefined) throw new Error(`legal entity ${legalEntity.legalEntityId} holds no version`);
  return last.values;
}

const draftOf = (held: Details, contactNumber: string): Draft => ({
  registeredName: held.registeredName,
  ssmNumber: held.ssmNumber,
  oldSsmNumber: held.oldSsmNumber ?? '',
  tin: held.tin,
  msicCode: held.msicCode,
  businessActivity: held.businessActivity,
  contactNumber,
  lines: held.address.lines,
  postcode: held.address.postcode,
  city: held.address.city,
  state: held.address.state,
  sst: held.sst !== null,
  sstNumber: held.sst?.number ?? '',
  sstFrom: held.sst?.from ?? '',
  sstUntil: held.sst?.until ?? '',
});

const compact = (typed: string) => typed.replace(/[\s-]/g, '').toUpperCase();

function oldForm(typed: string): string {
  const bare = compact(typed);
  return canonicalOldSsmNumber(bare.length < 2 ? bare : `${bare.slice(0, -1)}-${bare.slice(-1)}`);
}

function e164(typed: string): string {
  const digits = typed.replace(/[\s()-]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('60')) return `+${digits}`;
  return digits.startsWith('0') ? `+60${digits.slice(1)}` : digits;
}

function tinWords(tin: string): string | null {
  const found = tinProblem(tin);
  if (found === null) return null;
  switch (found.problem) {
    case 'individual':
      return t.legalEntities.problems.tinIndividual;
    case 'zero after prefix':
      return t.legalEntities.problems.tinZeroAfterPrefix(found.fixed);
    case 'no zero at end':
      return t.legalEntities.problems.tinEndsInZero(found.fixed);
    case 'form':
      return t.legalEntities.problems.tin;
  }
}

function bodyOf(draft: Draft): { readonly body: object } | { readonly problems: Partial<Record<Field, Problem>> } {
  const problems: Partial<Record<Field, Problem>> = {};
  const need = (field: Field, ok: boolean, words: string) => {
    if (!ok) problems[field] = fieldProblem(words);
  };
  const ssmNumber = canonicalSsmNumber(compact(draft.ssmNumber));
  const oldSsmNumber = draft.oldSsmNumber.trim() === '' ? null : oldForm(draft.oldSsmNumber);
  const tin = compact(draft.tin);
  const tinWrong = tinWords(tin);
  const contactNumber = e164(draft.contactNumber);
  const lines = draft.lines.map((line) => line.trim()).filter((line) => line !== '');
  need('registeredName', draft.registeredName.trim() !== '', t.legalEntities.problems.required);
  need('ssmNumber', SSM_NUMBER_PATTERN.test(ssmNumber), t.legalEntities.problems.ssmNumber);
  need('oldSsmNumber', oldSsmNumber === null || OLD_SSM_NUMBER_PATTERN.test(oldSsmNumber), t.legalEntities.problems.oldSsmNumber);
  need('tin', tinWrong === null, tinWrong ?? '');
  need('msicCode', MSIC_CODE_PATTERN.test(draft.msicCode.trim()), t.legalEntities.problems.msicCode);
  need('businessActivity', draft.businessActivity.trim() !== '', t.legalEntities.problems.required);
  need('contactNumber', CONTACT_NUMBER_PATTERN.test(contactNumber), t.legalEntities.problems.contactNumber);
  need('lines', lines.length > 0, t.legalEntities.problems.required);
  need('postcode', POSTCODE_PATTERN.test(draft.postcode.trim()), t.legalEntities.problems.postcode);
  need('city', draft.city.trim() !== '', t.legalEntities.problems.required);
  need('state', draft.state !== '', t.legalEntities.problems.state);
  if (draft.sst) {
    need('sstNumber', SST_NUMBER_PATTERN.test(draft.sstNumber.trim().toUpperCase()), t.legalEntities.problems.sstNumber);
    need('sstFrom', draft.sstFrom !== '', t.legalEntities.problems.sstFrom);
    need('sstUntil', draft.sstUntil === '' || draft.sstUntil >= draft.sstFrom, t.legalEntities.problems.sstUntil);
  }
  if (Object.keys(problems).length > 0) return { problems };
  const sst = draft.sst ? { number: draft.sstNumber.trim().toUpperCase(), from: draft.sstFrom, until: draft.sstUntil === '' ? null : draft.sstUntil } : null;
  return {
    body: {
      registeredName: draft.registeredName.trim(),
      ssmNumber,
      oldSsmNumber,
      tin,
      sst,
      msicCode: draft.msicCode.trim(),
      businessActivity: draft.businessActivity.trim(),
      contactNumber,
      address: { lines, postcode: draft.postcode.trim(), city: draft.city.trim(), state: draft.state, country: 'MY' },
    },
  };
}

const REFUSAL_FIELD: Readonly<Record<string, Field>> = { 'legal entity already recorded': 'ssmNumber', 'tin not valid': 'tin' };

async function revealPhones(groupId: string, legalEntityId: string): Promise<Phones | 'failed'> {
  try {
    const outcome = await command(groupId, ORGANISATION.feature, ORGANISATION.revealLegalEntityPhone, { legalEntityId }, newCommandId());
    if (outcome.outcome === 'unauthenticated') {
      toSignIn();
      return 'failed';
    }
    if (outcome.outcome !== 'accepted') return 'failed';
    const [shown] = (outcome.revealed ?? []) as readonly Partial<Phones>[];
    return { contactNumbers: shown?.contactNumbers ?? [] };
  } catch {
    return 'failed';
  }
}

const openDay = (outlet: Outlet, market: Loaded['market']): string => openDayAt(outlet, market, new Date());

function tradesAt(outlet: Outlet, loaded: Loaded): { readonly now: { readonly legalEntityId: string; readonly from: string } | null; readonly next: { readonly legalEntityId: string; readonly from: string } | null } {
  const versions = outlet.legalEntity?.versions ?? [];
  const open = openDay(outlet, loaded.market);
  return { now: legalEntityOn(versions, loaded.legalEntities, open)?.tradesUnder ?? null, next: versions.find((version) => version.from > open) ?? null };
}

function savedFrom(held: LegalEntity | null, loaded: Loaded, format: MarketFormat): { readonly from: string; readonly waits: boolean } {
  const outlets = loaded.outlets.map((outlet) => ({ versions: outlet.legalEntity?.versions ?? [], open: openDay(outlet, loaded.market) }));
  const { earliest, from } = legalEntityDates(outlets, held?.legalEntityId ?? '', format.today(), held?.versions.at(-1)?.from);
  return { from, waits: from > earliest };
}

function whoSet(setBy: string | null, staff: SignedIn): string {
  if (setBy === null) return t.legalEntities.who.system;
  return setBy === staff.staffId ? t.legalEntities.who.you : t.legalEntities.who.another;
}

function dayOf(legalEntity: LegalEntity, loaded: Loaded, format: MarketFormat): string {
  const days = loaded.outlets.filter((outlet) => tradesAt(outlet, loaded).now?.legalEntityId === legalEntity.legalEntityId).map((outlet) => openDay(outlet, loaded.market));
  return days.length === 0 ? format.today() : days.reduce((a, b) => (a < b ? a : b));
}

type Issued = { readonly kind: 'done' } | { readonly kind: 'refused'; readonly refusal: string; readonly words: string } | { readonly kind: 'failed'; readonly words: string };

async function issue(groupId: string, name: string, body: object): Promise<Issued> {
  try {
    const outcome = await command(groupId, ORGANISATION.feature, name, body, newCommandId());
    if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
      toSignIn();
      return { kind: 'failed', words: t.legalEntities.failed };
    }
    if (outcome.outcome === 'accepted') return { kind: 'done' };
    if (outcome.outcome === 'refused') return { kind: 'refused', refusal: outcome.refusal, words: t.legalEntities.refused[outcome.refusal] ?? t.legalEntities.failed };
    return { kind: 'failed', words: t.legalEntities.failed };
  } catch (error) {
    return { kind: 'failed', words: error instanceof Unanswered ? sayNoAnswer(error) : t.legalEntities.failed };
  }
}

const sameLegalEntity = (now: LegalEntity, opened: LegalEntity): boolean => now.setAt === opened.setAt && sameValue(now.versions.at(-1), opened.versions.at(-1)) && sameValue(now.identity ?? null, opened.identity ?? null);

async function legalEntityNow(groupId: string, legalEntityId: string): Promise<LegalEntity | undefined | 'failed'> {
  try {
    const [row] = rowsOf(await organisation.show(groupId, ORGANISATION.legalEntities, { legalEntityId }));
    return row;
  } catch {
    return 'failed';
  }
}

async function outletNow(groupId: string, outletId: string): Promise<Outlet | undefined | 'failed'> {
  try {
    const [row] = rowsOf(await organisation.show(groupId, ORGANISATION.outlets, { outletId }));
    return row;
  } catch {
    return 'failed';
  }
}

/** `/legal-entities` (routes.legalEntities): the group's legal entities, added and changed with `set legal entity`, and the one each outlet trades under (`set outlet legal entity`). */
export default function LegalEntitiesPage({ groupId }: PageProps<typeof routes.legalEntities>) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string>();
  const [notYours, setNotYours] = useState<SignedIn | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [phones, setPhones] = useState<ReadonlyMap<string, Phones | 'failed' | 'asking'>>(new Map());

  const load = useCallback(() => {
    currentStaff()
      .then(async (staff) => {
        if (staff === null) throw new SignedOut();
        if (staff.role !== 'owner') {
          setNotYours(staff);
          return;
        }
        const [legalEntities, outlets, market] = await Promise.all([organisation.show(groupId, ORGANISATION.legalEntities, { limit: 500 }).then(rowsOf), organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }).then(rowsOf), organisation.show(groupId, ORGANISATION.market).then(rowsOf)]);
        setLoaded({ staff, legalEntities: [...legalEntities].sort((a, b) => latestOf(a).registeredName.localeCompare(latestOf(b).registeredName)), outlets, market: market[0]?.market });
      })
      .catch(
(error: unknown) => {
        if (error instanceof SignedOut) toSignIn();
        else setFailed(error instanceof Unanswered ? sayNoAnswer(error) : t.legalEntities.loadFailed);
      });
  }, [groupId]);

  useEffect(load, [load]);

  const show = async (legalEntityId: string, fresh = false): Promise<Phones | 'failed'> => {
    const held = phones.get(legalEntityId);
    if (!fresh && held !== undefined && held !== 'failed' && held !== 'asking') return held;
    setPhones((before) => new Map([...before, [legalEntityId, 'asking']]));
    const shown = await revealPhones(groupId, legalEntityId);
    setPhones((before) => new Map([...before, [legalEntityId, shown]]));
    return shown;
  };
  const open = (which: string) => () => {
    if (which === 'new') {
      setEditing(which);
      return;
    }
    void show(which, true).then((shown) => {
      if (shown !== 'failed') setEditing(which);
    });
  };
  const close = () => {
    setEditing(null);
  };
  const hide = (legalEntityId: string) => {
    setPhones((before) => new Map([...before].filter(([id]) => id !== legalEntityId)));
  };
  const done = (legalEntityId: string | null) => {
    close();
    if (legalEntityId !== null) hide(legalEntityId);
    load();
  };
  const format = marketFormat(marketOf('MY'));

  return (
    <Screen kind="office" configures title={t.legalEntities.title} lead={t.legalEntities.lead} staff={{ groupId, who: loaded?.staff ?? notYours, outlet: null }}>
      {failed !== undefined && <Notice tone="error">{failed}</Notice>}
      {notYours !== null && <Notice tone="info">{t.legalEntities.notYours}</Notice>}
      {failed === undefined && notYours === null && loaded === null && <Loading label={t.legalEntities.loading} />}
      {loaded !== null && (
        <Stack gap="loose">
          {loaded.legalEntities.length === 0 && editing !== 'new' && <Notice tone="info">{t.legalEntities.none}</Notice>}
          {loaded.legalEntities.map((legalEntity) => {
            const shown = phones.get(legalEntity.legalEntityId);
            return editing === legalEntity.legalEntityId && shown !== undefined && shown !== 'failed' && shown !== 'asking' ? (
              <LegalEntityForm key={legalEntity.legalEntityId} groupId={groupId} held={legalEntity} saved={savedFrom(legalEntity, loaded, format)} format={format} contactNumber={shown.contactNumbers.at(-1)?.phone ?? ''} onDone={() => { done(legalEntity.legalEntityId); }} onCancel={() => { done(legalEntity.legalEntityId); }} />
            ) : (
              <LegalEntityCard
                key={legalEntity.legalEntityId}
                legalEntity={legalEntity}
                loaded={loaded}
                format={format}
                phones={shown}
                onShow={() => void show(legalEntity.legalEntityId)}
                onHide={() => {
                  hide(legalEntity.legalEntityId);
                }}
                onChange={open(legalEntity.legalEntityId)}
              />
            );
          })}
          {editing === 'new' ? (
            <LegalEntityForm groupId={groupId} held={null} saved={savedFrom(null, loaded, format)} format={format} contactNumber="" onDone={() => { done(null); }} onCancel={close} />
          ) : (
            <Row>
              <Button variant={loaded.legalEntities.length === 0 ? 'primary' : 'secondary'} icon="plus" onClick={open('new')}>
                {t.legalEntities.add}
              </Button>
            </Row>
          )}
          {loaded.legalEntities.length > 0 && <OutletsSection groupId={groupId} loaded={loaded} format={format} onSet={load} />}
        </Stack>
      )}
    </Screen>
  );
}

function sstOf(sst: Details['sst'], format: MarketFormat): string {
  if (sst === null) return t.legalEntities.facts.sstNone;
  return sst.until === null ? t.legalEntities.facts.sstSince(sst.number, format.day(sst.from)) : t.legalEntities.facts.sstEnded(sst.number, format.day(sst.from), format.day(sst.until));
}

const addressOf = (address: Details['address']) => [...address.lines, `${address.postcode} ${address.city}`, MY_STATES[address.state]];

const ssmOf = (details: Details) => (details.oldSsmNumber === null ? details.ssmNumber : `${details.ssmNumber} (${details.oldSsmNumber})`);

function factsOf(details: Details, format: MarketFormat): readonly { readonly id: string; readonly label: string; readonly value: ReactNode; readonly data: string }[] {
  const words = t.legalEntities.fields;
  return [
    { id: 'registeredName', label: words.registeredName.label, value: details.registeredName, data: details.registeredName },
    { id: 'ssmNumber', label: words.ssmNumber.label, value: ssmOf(details), data: ssmOf(details) },
    { id: 'tin', label: words.tin.label, value: details.tin, data: details.tin },
    { id: 'sst', label: t.legalEntities.facts.sst, value: sstOf(details.sst, format), data: sstOf(details.sst, format) },
    { id: 'msic', label: words.msicCode.label, value: `${details.msicCode} ${details.businessActivity}`, data: `${details.msicCode} ${details.businessActivity}` },
    { id: 'address', label: t.legalEntities.facts.address, value: <Lines items={addressOf(details.address).map((line, at) => ({ key: String(at), text: line }))} />, data: addressOf(details.address).join('\n') },
  ];
}

function LegalEntityCard({ legalEntity, loaded, format, phones, onShow, onHide, onChange }: {
  readonly legalEntity: LegalEntity;
  readonly loaded: Loaded;
  readonly format: MarketFormat;
  readonly phones: Phones | 'failed' | 'asking' | undefined;
  readonly onShow: () => void;
  readonly onHide: () => void;
  readonly onChange: () => void;
}) {
  const day = dayOf(legalEntity, loaded, format);
  const versions = legalEntity.versions;
  const inForce = versionOn(versions, day) ?? versions[0];
  if (inForce === undefined) return null;
  const waiting = versions.filter((version) => version.from > inForce.from);
  const shown = phones === undefined || phones === 'failed' || phones === 'asking' ? null : phones;
  const phoneOf = (version: Version): string => {
    if (shown !== null) return versionOn(shown.contactNumbers, version.from)?.phone ?? '';
    return versions.some((later) => later.from > version.from && later.contactNumberChanged) ? '********' : (legalEntity.identity?.phone ?? '');
  };
  const trading = loaded.outlets.filter((outlet) => tradesAt(outlet, loaded).now?.legalEntityId === legalEntity.legalEntityId).map((outlet) => outlet.name);
  const phoneLabel = t.legalEntities.fields.contactNumber.label;
  return (
    <Section
      title={inForce.values.registeredName}
      testId={`legal-entity-${inForce.values.ssmNumber}`}
      aside={
        <Button variant="secondary" onClick={onChange}>
          {t.legalEntities.change}
        </Button>
      }
    >
      <Stack>
        <Facts
          items={[
            ...factsOf(inForce.values, format).filter((fact) => fact.id !== 'registeredName'),
            {
              id: 'phone',
              label: phoneLabel,
              value: (
                <MaskedValue
                  masked={phoneOf(inForce)}
                  value={shown === null ? null : phoneOf(inForce)}
                  busy={phones === 'asking'}
                  failed={phones === 'failed' ? t.legalEntities.phone.failed : undefined}
                  showLabel={t.legalEntities.phone.show}
                  hideLabel={t.legalEntities.phone.hide}
                  onShow={onShow}
                  onHide={onHide}
                  layout="fact"
                />
              ),
            },
            { id: 'from', label: t.legalEntities.facts.appliesFrom, value: format.day(inForce.from) },
            { id: 'setAt', label: t.legalEntities.facts.lastSet, value: t.legalEntities.facts.setBy(format.dateTime(legalEntity.setAt), whoSet(legalEntity.setBy, loaded.staff)) },
            { id: 'outlets', label: t.legalEntities.facts.outlets, value: trading.length === 0 ? t.legalEntities.facts.noOutlets : trading.join(', ') },
          ]}
        />
        {waiting.map((version, at) => {
          const before = factsOf((waiting[at - 1] ?? inForce).values, format);
          const changed = factsOf(version.values, format).filter((fact) => before.find((held) => held.id === fact.id)?.data !== fact.data);
          return (
            <Stack key={version.from}>
              <Notice tone="info">{t.legalEntities.pending(format.day(version.from))}</Notice>
              <Facts items={[...changed, ...(version.contactNumberChanged ? [{ id: 'phone', label: phoneLabel, value: phoneOf(version) }] : [])]} />
            </Stack>
          );
        })}
      </Stack>
    </Section>
  );
}

function LegalEntityForm({ groupId, held, saved, format, contactNumber, onDone, onCancel }: { readonly groupId: string; readonly held: LegalEntity | null; readonly saved: { readonly from: string; readonly waits: boolean }; readonly format: MarketFormat; readonly contactNumber: string; readonly onDone: () => void; readonly onCancel: () => void }) {
  const [opened] = useState(held);
  const [draft, setDraft] = useState<Draft>(() => (opened === null ? EMPTY : draftOf(latestOf(opened), contactNumber)));
  const [problems, setProblems] = useState<Partial<Record<Field, Problem>>>({});
  const [state, setState] = useState<{ readonly kind: 'idle' | 'busy' } | { readonly kind: 'failed'; readonly words: string }>({ kind: 'idle' });
  const words = t.legalEntities.fields;

  const edit = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
  };
  const save = async () => {
    const read = bodyOf(draft);
    if ('problems' in read) {
      setProblems(read.problems);
      return;
    }
    setProblems({});
    setState({ kind: 'busy' });
    if (opened !== null) {
      const now = await legalEntityNow(groupId, opened.legalEntityId);
      if (now === 'failed' || now === undefined || !sameLegalEntity(now, opened)) {
        setState({ kind: 'failed', words: now === 'failed' ? t.legalEntities.failed : t.legalEntities.changedSince });
        return;
      }
    }
    const issued = await issue(groupId, ORGANISATION.setLegalEntity, opened === null ? read.body : { ...read.body, legalEntityId: opened.legalEntityId });
    if (issued.kind === 'done') {
      onDone();
      return;
    }
    const field = issued.kind === 'refused' ? REFUSAL_FIELD[issued.refusal] : undefined;
    if (field !== undefined) setProblems({ [field]: fieldProblem(issued.words) });
    setState({ kind: 'failed', words: issued.words });
  };
  const text = (field: Exclude<Field, 'lines' | 'state'>, more: { readonly width?: 'short'; readonly inputMode?: 'numeric' | 'tel'; readonly type?: 'date'; readonly optional?: boolean } = {}) => (
    <TextField
      label={words[field].label}
      {...(words[field].hint !== '' && { hint: words[field].hint })}
      {...(more.optional === true && { optionalLabel: t.legalEntities.optional })}
      width={more.width ?? 'full'}
      {...(more.inputMode !== undefined && { inputMode: more.inputMode })}
      {...(more.type !== undefined && { type: more.type })}
      value={draft[field]}
      error={problems[field]}
      onChange={(event) => {
        edit({ [field]: event.target.value });
      }}
    />
  );

  return (
    <Section title={held === null ? t.legalEntities.addTitle : t.legalEntities.changeTitle(latestOf(held).registeredName)} lead={held !== null && saved.waits ? t.legalEntities.changeLead : t.legalEntities.addLead}>
      <Form
        label={held === null ? t.legalEntities.addTitle : t.legalEntities.changeTitle(latestOf(held).registeredName)}
        onSubmit={() => void save()}
        submit={t.legalEntities.save}
        busy={state.kind === 'busy'}
        busyLabel={t.legalEntities.saving}
        failure={state.kind === 'failed' ? state.words : undefined}
        also={
          <Button type="button" variant="quiet" onClick={onCancel}>
            {t.legalEntities.cancel}
          </Button>
        }
      >
        {text('registeredName')}
        <FieldGrid>
          {text('ssmNumber', { width: 'short', inputMode: 'numeric' })}
          {text('oldSsmNumber', { width: 'short', optional: true })}
          {text('tin', { width: 'short' })}
          {text('msicCode', { width: 'short', inputMode: 'numeric' })}
          {text('businessActivity')}
        </FieldGrid>
        {text('contactNumber', { inputMode: 'tel' })}
        <LinesField
          legend={words.lines.label}
          hint={words.lines.hint}
          error={problems.lines}
          lines={draft.lines}
          onLines={(lines) => {
            edit({ lines });
          }}
          max={ADDRESS_LINES_MOST}
          maxLength={150}
          words={t.legalEntities.lines}
        />
        <FieldGrid>
          {text('postcode', { width: 'short', inputMode: 'numeric' })}
          {text('city')}
          <SelectField
            label={words.state.label}
            hint={words.state.hint}
            value={draft.state}
            error={problems.state}
            onChange={(event) => {
              edit({ state: MY_STATE_CODES.find((code) => code === event.target.value) ?? '' });
            }}
          >
            <option value="">{t.legalEntities.pickState}</option>
            {MY_STATE_CODES.map((code) => (
              <option key={code} value={code}>
                {MY_STATES[code]}
              </option>
            ))}
          </SelectField>
        </FieldGrid>
        <Checkbox
          label={t.legalEntities.sstRegistered}
          hint={t.legalEntities.sstHint}
          checked={draft.sst}
          onChange={(event) => {
            edit({ sst: event.target.checked });
          }}
        />
        {draft.sst && (
          <>
            {text('sstNumber')}
            <FieldGrid>
              {text('sstFrom', { type: 'date' })}
              {text('sstUntil', { type: 'date', optional: true })}
            </FieldGrid>
          </>
        )}
        <Text tone="muted">{t.legalEntities.savedFrom(format.day(saved.from))}</Text>
      </Form>
    </Section>
  );
}

function OutletsSection({ groupId, loaded, format, onSet }: { readonly groupId: string; readonly loaded: Loaded; readonly format: MarketFormat; readonly onSet: () => void }) {
  const names = new Map(loaded.legalEntities.map((legalEntity) => [legalEntity.legalEntityId, latestOf(legalEntity).registeredName]));
  return (
    <Section title={t.legalEntities.outlets.title} lead={t.legalEntities.outlets.lead}>
      <Stack>
        {loaded.outlets.length === 0 && <Text tone="muted">{t.legalEntities.outlets.none}</Text>}
        {loaded.outlets.map((outlet) => (
          <OutletRow key={`${outlet.outletId}:${outlet.legalEntity?.setAt ?? ''}`} groupId={groupId} outlet={outlet} loaded={loaded} names={names} format={format} onSet={onSet} />
        ))}
      </Stack>
    </Section>
  );
}

function OutletRow({ groupId, outlet, loaded, names, format, onSet }: { readonly groupId: string; readonly outlet: Outlet; readonly loaded: Loaded; readonly names: ReadonlyMap<string, string>; readonly format: MarketFormat; readonly onSet: () => void }) {
  const versions = outlet.legalEntity?.versions ?? [];
  const latest = versions.at(-1)?.legalEntityId;
  const [picked, setPicked] = useState(latest ?? '');
  const [state, setState] = useState<{ readonly kind: 'idle' | 'busy' } | { readonly kind: 'failed' | 'same'; readonly words: string }>({ kind: 'idle' });
  const abroad = marketAt(outlet, loaded.market).market !== 'MY';
  const nameOf = (legalEntityId: string) => names.get(legalEntityId) ?? legalEntityId;
  const { now: trades, next } = tradesAt(outlet, loaded);
  const now =
    trades === null
      ? next === null
        ? t.legalEntities.outlets.notSet
        : t.legalEntities.outlets.from(nameOf(next.legalEntityId), format.day(next.from))
      : next === null
        ? t.legalEntities.outlets.since(nameOf(trades.legalEntityId), format.day(trades.from))
        : t.legalEntities.outlets.moving(nameOf(next.legalEntityId), format.day(next.from), nameOf(trades.legalEntityId));
  const setLine = outlet.legalEntity === undefined ? null : t.legalEntities.facts.setBy(format.dateTime(outlet.legalEntity.setAt), whoSet(outlet.legalEntity.setBy, loaded.staff));
  const pickedFirst = loaded.legalEntities.find((legalEntity) => legalEntity.legalEntityId === picked)?.versions[0]?.from;
  const pickedFrom = picked === '' || picked === latest || pickedFirst === undefined ? null : outletLegalEntityFrom(openDay(outlet, loaded.market), versions, pickedFirst);

  const save = async () => {
    if (picked === '') return;
    if (picked === latest) {
      const last = versions.at(-1);
      setState({ kind: 'same', words: next !== null && last !== undefined && last.legalEntityId === next.legalEntityId ? t.legalEntities.outlets.alreadyMoving(nameOf(picked), format.day(next.from)) : t.legalEntities.outlets.already(nameOf(picked)) });
      return;
    }
    setState({ kind: 'busy' });
    const fresh = await outletNow(groupId, outlet.outletId);
    if (fresh === 'failed' || fresh === undefined || !sameValue(fresh.legalEntity ?? null, outlet.legalEntity ?? null)) {
      setState({ kind: 'failed', words: fresh === 'failed' ? t.legalEntities.failed : t.legalEntities.outlets.changedSince });
      return;
    }
    const issued = await issue(groupId, ORGANISATION.setOutletLegalEntity, { outletId: outlet.outletId, legalEntityId: picked });
    if (issued.kind === 'done') {
      setState({ kind: 'idle' });
      onSet();
    } else setState({ kind: 'failed', words: issued.words });
  };

  if (abroad) return <Facts items={[{ label: outlet.name, value: t.legalEntities.outlets.abroad }]} />;
  const said = state.kind === 'same' ? state.words : pickedFrom === null ? [now, setLine].filter((line) => line !== null).join('. ') : t.legalEntities.outlets.wouldApply(format.day(pickedFrom));
  return (
    <Form label={outlet.name} onSubmit={() => void save()} submit={t.legalEntities.outlets.set} submitVariant="secondary" busy={state.kind === 'busy'} busyLabel={t.legalEntities.saving} failure={state.kind === 'failed' ? state.words : undefined} also={<Text tone="muted">{said}</Text>}>
      <SelectField
        label={outlet.name}
        value={picked}
        onChange={(event) => {
          setPicked(event.target.value);
          setState({ kind: 'idle' });
        }}
      >
        {latest === undefined && <option value="">{t.legalEntities.outlets.pick}</option>}
        {[...names].map(([legalEntityId, name]) => (
          <option key={legalEntityId} value={legalEntityId}>
            {name}
          </option>
        ))}
      </SelectField>
    </Form>
  );
}
