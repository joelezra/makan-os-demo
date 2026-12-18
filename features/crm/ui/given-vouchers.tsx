import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Chip,
  DetailFacts,
  DetailSection,
  DetailSheet,
  FilterSelect,
  FilterSheet,
  Loading,
  Notice,
  RecordTable,
  Row,
  Screen,
  SearchField,
  Section,
  Stack,
  Text,
  TextField,
  Toolbar,
  Unanswered,
  canIssue,
  canList,
  command,
  currentStaff,
  newCommandId,
  rowsOf,
  saveXlsx,
  sayNoAnswer,
  toSignIn,
  SignedOut,
  type MarketFormat,
  type PageProps,
  type SignedIn,
} from '@makan/command-center/kit';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { VOUCHER_REFERENCE_PATTERN, memberNumberOf, parsePhoneInput, type routes } from '../domain/values.ts';
import { formatOf, useFaces } from './face.ts';
import { useStaffFrame } from './station.ts';
import { GIVEN_STATUSES, GIVEN_TYPES, NO_GIVEN_FILTERS, givenMatches, givenRowsOf, givenSheetOf, type GivenFilters, type GivenReads, type GivenRow, type GivenStatus, type GivenStep } from './given-rows.ts';
import { t } from './given-vouchers.strings.ts';
import { t as crmWords } from './strings.ts';
import { crm, organisation } from './reads.ts';

const PAGE = 500;
const SHOWN = 200;

const STATUS_TONE: Readonly<Record<GivenStatus, 'ok' | 'brand' | 'neutral' | 'muted' | 'warn'>> = {
  usable: 'ok',
  held: 'warn',
  used: 'neutral',
  cancelled: 'muted',
  expired: 'muted',
};

async function everyPage<R>(read: (after: string | undefined) => Promise<readonly R[]>, keyOf: (row: R) => string): Promise<readonly R[]> {
  const all: R[] = [];
  for (;;) {
    const last = all.at(-1);
    const page = await read(last === undefined ? undefined : keyOf(last));
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

async function readAll(groupId: string): Promise<{
  readonly reads: GivenReads;
  readonly outlets: ReadonlyMap<string, string>;
}> {
  const [vouchers, histories, members, runs, cards, campaigns, outlets] = await Promise.all([
    everyPage(
      async (after) => rowsOf(await crm.show(groupId, 'vouchers', { limit: PAGE, after })),
      (row) => row.voucherId,
    ),
    everyPage(
      async (after) => rowsOf(await crm.show(groupId, 'voucher-history', { limit: PAGE, after })),
      (row) => row.voucherId,
    ),
    everyPage(
      async (after) => rowsOf(await crm.show(groupId, 'members', { limit: PAGE, after })),
      (row) => row.memberId,
    ),
    everyPage(
      async (after) => rowsOf(await crm.show(groupId, 'print-runs', { limit: PAGE, after })),
      (row) => row.printRunId,
    ),
    everyPage(
      async (after) => rowsOf(await crm.show(groupId, 'card-history', { limit: PAGE, after })),
      (row) => `${row.printRunId}:${String(row.serial)}`,
    ),
    everyPage(
      async (after) => rowsOf(await crm.show(groupId, 'campaigns', { limit: PAGE, after })),
      (row) => row.campaignId,
    ),
    organisation.show(groupId, ORGANISATION.outlets, { limit: PAGE }).then((o) => new Map(rowsOf(o).map(({ outletId, name }) => [outletId, name]))),
  ]);
  return {
    reads: { vouchers, histories, members, runs, cards, campaigns },
    outlets,
  };
}

/** `/crm/given-vouchers` (routes.givenVouchers): every voucher given, member vouchers and cash voucher cards, its history, and a manager's recorded export (journey crm.voucher-history). */
export default function GivenVouchersPage({ groupId }: PageProps<typeof routes.givenVouchers>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const faces = useFaces(groupId);
  const format = formatOf(faces);
  const frame = useStaffFrame(groupId, staff);
  const [state, setState] = useState<'loading' | 'refreshing' | 'idle' | 'failed' | 'not allowed'>('loading');
  const [failure, setFailure] = useState<string>();
  const [loaded, setLoaded] = useState<{
    readonly reads: GivenReads;
    readonly outlets: ReadonlyMap<string, string>;
  } | null>(null);

  const load = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      setState(mode);
      try {
        const who = await currentStaff();
        if (who === null) throw new SignedOut();
        setStaff(who);
        if (!canList(who, 'crm', 'voucher-history')) {
          setState('not allowed');
          return;
        }
        setLoaded(await readAll(groupId));
        setState('idle');
      } catch (error) {
        if (error instanceof SignedOut) {
          toSignIn();
          return;
        }
        setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.loadFailed);
        setState('failed');
      }
    },
    [groupId],
  );

  useEffect(() => {
    void load('loading');
  }, [load]);

  const rows = useMemo(() => (loaded === null ? [] : givenRowsOf(loaded.reads, format)), [loaded, format]);
  const outletName = (outletId: string) => loaded?.outlets.get(outletId) ?? outletId;

  return (
    <Screen
      kind="office"
      wide
      title={t.title}
      staff={frame}
      actions={
        (state === 'idle' || state === 'refreshing') && (
          <Button variant="secondary" icon="refresh" busy={state === 'refreshing'} busyLabel={t.loading} onClick={() => void load('refreshing')}>
            {t.refresh}
          </Button>
        )
      }
    >
      {state === 'loading' && <Loading label={t.loading} />}
      {state === 'not allowed' && <Notice tone="info">{t.notAllowed}</Notice>}
      {state === 'failed' && failure !== undefined && (
        <Notice
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void load('loading')}>
              {t.retry}
            </Button>
          }
        >
          {failure}
        </Notice>
      )}
      {loaded !== null && (state === 'idle' || state === 'refreshing') && <GivenList groupId={groupId} rows={rows} outletName={outletName} exports={canIssue(staff, 'crm', 'export-vouchers')} format={format} />}
    </Screen>
  );
}

function GivenList({
  groupId,
  rows,
  outletName,
  exports,
  format,
}: {
  readonly groupId: string;
  readonly rows: readonly GivenRow[];
  readonly outletName: (outletId: string) => string;
  readonly exports: boolean;
  readonly format: MarketFormat;
}) {
  const [filters, setFilters] = useState<GivenFilters>(NO_GIVEN_FILTERS);
  const [phoneMissing, setPhoneMissing] = useState(false);
  const [shown, setShown] = useState(SHOWN);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'idle' | 'busy' | 'failed' | 'done'>('idle');

  useEffect(() => {
    const typed = filters.words.trim();
    const phone = typed === '' || VOUCHER_REFERENCE_PATTERN.test(typed.toUpperCase()) || memberNumberOf(typed.replace(/^#/, '')) !== null ? null : parsePhoneInput(typed, format.facts.market);
    setPhoneMissing(false);
    if (phone === null) {
      setFilters((before) => (before.phoneMemberId === null ? before : { ...before, phoneMemberId: null }));
      return;
    }
    let live = true;
    void crm.show(groupId, 'members', { phone: phone.e164, limit: 1 }).then(
      (outcome) => {
        if (!live) return;
        const memberId = rowsOf(outcome)[0]?.memberId ?? null;
        setPhoneMissing(memberId === null);
        setFilters((before) => ({
          ...before,
          phoneMemberId: memberId ?? 'none',
        }));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [groupId, filters.words, format]);

  if (rows.length === 0) {
    return (
      <Section>
        <Text tone="muted">{t.noneGiven}</Text>
      </Section>
    );
  }
  const matching = rows.filter((row) => givenMatches(row, filters));
  const opened = rows.find((row) => row.key === openKey) ?? null;
  const f = t.filters;
  const set =
    <K extends keyof GivenFilters>(key: K) =>
    (value: GivenFilters[K]) => {
      setFilters((before) => ({ ...before, [key]: value }));
      setShown(SHOWN);
    };
  const exportXlsx = async () => {
    setExporting('busy');
    try {
      const outcome = await command(groupId, 'crm', 'export-vouchers', { exportId: newCommandId(), count: matching.length }, newCommandId());
      if (outcome.outcome === 'unauthenticated') throw new SignedOut();
      if (outcome.outcome !== 'accepted') throw new Error(`export vouchers answered '${outcome.outcome}'`);
      await saveXlsx(t.export.fileName(format.today()), givenSheetOf(matching, format, outletName));
      setExporting('done');
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setExporting('failed');
    }
  };
  const c = t.columns;
  const none = (
    <Text inline tone="muted">
      {t.noValue}
    </Text>
  );

  return (
    <Stack gap="tight">
      <Toolbar
        end={
          <Text inline tone="muted">
            {t.summary(format.count(matching.length), format.count(rows.length))}
          </Text>
        }
      >
        <SearchField label={t.search} value={filters.words} onValue={set('words')} />
        <FilterSelect
          label={f.type}
          value={filters.type}
          onValue={set('type')}
          options={[
            { value: 'all', label: f.all },
            ...GIVEN_TYPES.map((type) => ({
              value: type,
              label: t.types[type],
            })),
          ]}
        />
        <FilterSelect
          label={f.status}
          value={filters.status}
          onValue={set('status')}
          options={[
            { value: 'all', label: f.all },
            ...GIVEN_STATUSES.map((status) => ({
              value: status,
              label: t.statuses[status],
            })),
          ]}
        />
        <FilterSheet
          label={f.label}
          active={Number(filters.from !== '') + Number(filters.until !== '')}
          clear={f.clear}
          done={f.done(format.count(matching.length))}
          onClear={() => {
            setFilters((before) => ({ ...before, from: '', until: '' }));
          }}
        >
          <TextField
            label={f.givenFrom}
            type="date"
            name="given-from"
            value={filters.from}
            onChange={(event) => {
              set('from')(event.target.value);
            }}
          />
          <TextField
            label={f.givenUntil}
            type="date"
            name="given-until"
            value={filters.until}
            onChange={(event) => {
              set('until')(event.target.value);
            }}
          />
        </FilterSheet>
        {exports && (
          <Button variant="secondary" icon="download" busy={exporting === 'busy'} busyLabel={t.export.busy} onClick={() => void exportXlsx()}>
            {t.export.label}
          </Button>
        )}
      </Toolbar>
      {exporting === 'failed' && <Notice tone="error">{t.export.failed}</Notice>}
      {exporting === 'done' && <Notice tone="success">{t.export.done(format.count(matching.length))}</Notice>}
      {phoneMissing && <Notice tone="info">{t.phoneNotFound}</Notice>}
      {matching.length === 0 ? (
        <Section>
          <Text tone="muted">{t.noMatch}</Text>
        </Section>
      ) : (
        <RecordTable
          rows={matching.slice(0, shown)}
          keyOf={(row) => row.key}
          selected={openKey}
          phone="lines"
          open={{
            label: (row) => t.open(row.reference),
            onOpen: (row) => {
              setOpenKey(row.key);
            },
          }}
          columns={[
            {
              label: c.reference,
              cell: (row) => (
                <Text inline tone="figures">
                  {row.reference}
                </Text>
              ),
            },
            {
              label: c.status,
              line: 'end',
              cell: (row) => <Chip tone={STATUS_TONE[row.status]}>{t.statuses[row.status]}</Chip>,
            },
            {
              label: c.type,
              line: 'under',
              cell: (row) => <Text inline>{t.types[row.type]}</Text>,
            },
            {
              label: c.member,
              cell: (row) => (row.member === null ? none : <MemberCell member={row.member} />),
            },
            {
              label: c.campaign,
              wrap: true,
              cell: (row) => <Text inline>{row.campaign}</Text>,
            },
            { label: c.how, cell: (row) => <Text inline>{row.how}</Text> },
            {
              label: c.given,
              cell: (row) => <Text inline>{format.date(row.givenAt)}</Text>,
            },
            {
              label: c.validUntil,
              cell: (row) => <Text inline>{row.validUntil === null ? t.noEnd : format.day(row.validUntil)}</Text>,
            },
            {
              label: c.usedAt,
              wrap: true,
              cell: (row) => (row.used === null ? none : <Text inline>{outletName(row.used.outletId)}</Text>),
            },
            {
              label: c.receipt,
              cell: (row) =>
                row.receipt === null ? (
                  none
                ) : (
                  <Text inline tone="figures">
                    {row.receipt}
                  </Text>
                ),
            },
          ]}
        />
      )}
      {matching.length > shown && (
        <Row justify="start">
          <Button
            variant="secondary"
            onClick={() => {
              setShown(shown + SHOWN);
            }}
          >
            {t.showMore}
          </Button>
        </Row>
      )}
      <DetailSheet
        open={openKey !== null}
        onClose={() => {
          setOpenKey(null);
        }}
        title={opened?.reference ?? ''}
      >
        {opened !== null && <GivenDetails row={opened} outletName={outletName} format={format} />}
      </DetailSheet>
    </Stack>
  );
}

function MemberCell({ member }: { readonly member: NonNullable<GivenRow['member']> }) {
  return (
    <Stack gap="tight">
      <Text inline>{member.memberNumber === null ? t.noValue : t.memberNumber(String(member.memberNumber))}</Text>
      <Text inline tone="muted">
        {member.phone ?? t.erased}
      </Text>
    </Stack>
  );
}

function stepWords(step: GivenStep, outletName: (outletId: string) => string, format: MarketFormat): string {
  switch (step.kind) {
    case 'issued':
      return t.steps.issued;
    case 'viewed':
      return t.steps.viewed;
    case 'revised':
      return t.steps.revised;
    case 'printed':
      return t.steps.printed;
    case 'voided':
      return t.steps.voided;
    case 'held':
      return t.steps.held(step.stationId, outletName(step.outletId));
    case 'released':
      return t.steps.released(step.stationId, t.releaseReasons[step.reason]);
    case 'hold lapsed':
      return t.steps.holdLapsed(step.stationId);
    case 'redeemed': {
      const where = step.again ? t.steps.redeemedAgain(outletName(step.outletId)) : t.steps.redeemed(outletName(step.outletId));
      return step.receiptNumber === null ? where : `${where} · ${t.steps.receipt(step.receiptNumber, step.discountSen === null ? t.noValue : format.money(step.discountSen))}`;
    }
    case 'revoked':
      return t.steps.revoked(crmWords.revokeVoucher.reasons[step.reason]);
    case 'lapsed':
      return t.steps.lapsed;
  }
}

function GivenDetails({ row, outletName, format }: { readonly row: GivenRow; readonly outletName: (outletId: string) => string; readonly format: MarketFormat }) {
  const c = t.columns;
  return (
    <>
      <DetailSection title={t.details}>
        <DetailFacts
          items={[
            { label: c.type, value: t.types[row.type] },
            {
              label: c.status,
              value: <Chip tone={STATUS_TONE[row.status]}>{t.statuses[row.status]}</Chip>,
            },
            ...(row.member === null
              ? []
              : [
                  {
                    label: c.member,
                    value: <MemberCell member={row.member} />,
                  },
                ]),
            { label: c.campaign, value: row.campaign },
            { label: c.how, value: row.how },
            { label: c.given, value: format.dateTime(row.givenAt) },
            {
              label: c.validUntil,
              value: row.validUntil === null ? t.noEnd : format.day(row.validUntil),
            },
          ]}
        />
      </DetailSection>
      <DetailSection title={t.history} testId="voucher-history">
        <DetailFacts
          items={row.steps.map((step) => ({
            label: format.dateTime(step.at),
            value: stepWords(step, outletName, format),
          }))}
        />
      </DetailSection>
    </>
  );
}
