import { useState } from 'react';
import { Button, DetailFacts, DetailSheet, Form, Loading, Notice, RecordTable, Screen, Section, SelectField, SignedOut, Text, TextField, Toast, canIssue, canList, currentStaff, fieldProblem, rowsOf, type PageProps, type Problem } from '@makan/command-center/kit';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { COSTING_METHODS, MOST_ACCOUNT_CODE_CHARS, STARTING_COSTING_METHOD, type routes } from '../domain/values.ts';
import { FEATURE, issue, organisation, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type Codes = WmsRow<'ledger-accounts'>['accounts'];
type Account = keyof Codes;

const ACCOUNTS: readonly Account[] = ['stock', 'purchases', 'waste', 'lostInTransit'];
const CODE = /^[A-Za-z0-9][A-Za-z0-9./-]*$/;

interface Company {
  readonly legalEntityId: string;
  readonly name: string;
  readonly accounts: Codes | null;
}

interface Loaded {
  readonly method: string;
  readonly companies: readonly Company[] | 'not read';
}

async function readAccounts(groupId: string): Promise<Loaded> {
  const staff = await currentStaff();
  if (staff === null) throw new SignedOut('no staff session');
  const [method, codes, entities] = await Promise.all([
    wms.show(groupId, 'costing-method').then(rowsOf),
    wms.show(groupId, 'ledger-accounts').then(rowsOf),
    canList(staff, ORGANISATION.feature, ORGANISATION.legalEntities) ? organisation.show(groupId, ORGANISATION.legalEntities, { limit: 500 }).then(rowsOf) : Promise.resolve('not read' as const),
  ]);
  const byEntity = new Map(codes.map((row) => [row.legalEntityId, row.accounts]));
  return {
    method: method[0]?.method ?? STARTING_COSTING_METHOD,
    companies:
      entities === 'not read'
        ? 'not read'
        : entities
            .flatMap(({ legalEntityId, versions }) => {
              const latest = versions.at(-1);
              return latest === undefined ? [] : [{ legalEntityId, name: latest.values.registeredName, accounts: byEntity.get(legalEntityId) ?? null }];
            })
            .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** `/stock/accounts` (routes.ledgerAccounts): the group's costing method (wms.md 7.3, Q-WMS-6) and each legal entity's AutoCount accounts for its month-end pack, set in the command centre (J02). */
export default function LedgerAccountsPage({ groupId }: PageProps<typeof routes.ledgerAccounts>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readAccounts);
  const [open, setOpen] = useState<Company | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const may = (name: string) => canIssue(group?.staff ?? null, FEATURE, name);
  const words = t.accounts;

  const done = (text: string) => {
    setOpen(null);
    setSaid({ at: Date.now(), text });
    void reload();
  };

  return (
    <Screen kind="office" wide configures title={words.title} lead={words.lead} staff={{ groupId, who: group?.staff ?? null }}>
      {loaded === undefined && <Loading label={t.common.loading} />}
      {loaded === null && (
        <Notice
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void reload()}>
              {t.common.retry}
            </Button>
          }
        >
          {failure ?? t.common.loadFailed}
        </Notice>
      )}
      {loaded !== undefined && loaded !== null && group !== null && (
        <>
          <Section>
            {may('set-costing-method') ? (
              <MethodForm key={loaded.method} groupId={groupId} method={loaded.method} onSaved={done} />
            ) : (
              <DetailFacts items={[{ label: words.costing, value: words.methods[loaded.method] ?? loaded.method }]} />
            )}
          </Section>
          <Section>
            <Text tone="strong">{words.codes}</Text>
            <Text tone="muted" pretty>
              {words.codesLead}
            </Text>
          </Section>
          {loaded.companies === 'not read' ? (
            <Notice tone="info">{words.notRead}</Notice>
          ) : loaded.companies.length === 0 ? (
            <Section>
              <Text tone="muted">{words.noLegalEntities}</Text>
            </Section>
          ) : (
            <RecordTable
              rows={loaded.companies}
              keyOf={(company) => company.legalEntityId}
              selected={open?.legalEntityId ?? null}
              open={{
                label: (company) => words.open(company.name),
                onOpen: (company) => {
                  setOpen(company);
                },
              }}
              columns={[
                { label: words.columns.legalEntity, cell: (company) => company.name, wrap: true },
                ...ACCOUNTS.map((account) => ({ label: words.columns[account], cell: (company: Company) => company.accounts?.[account] ?? words.notSet })),
              ]}
            />
          )}
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open?.name ?? ''}
          >
            {open !== null &&
              (may('set-ledger-accounts') ? (
                <CodesForm key={open.legalEntityId} groupId={groupId} company={open} onSaved={done} />
              ) : (
                <DetailFacts items={ACCOUNTS.map((account) => ({ label: words[account], value: open.accounts?.[account] ?? words.notSet }))} />
              ))}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

function MethodForm({ groupId, method, onSaved }: { readonly groupId: string; readonly method: string; readonly onSaved: (text: string) => void }) {
  const words = t.accounts;
  const [picked, setPicked] = useState(method);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'set-costing-method', { method: picked });
    setBusy(false);
    if (issued.kind === 'done') onSaved(words.methodSaved(words.methods[picked] ?? picked));
    else setFailure(issued.words);
  };

  return (
    <Form label={words.costing} onSubmit={() => void save()} submit={words.saveMethod} busy={busy} busyLabel={t.common.saving} failure={failure}>
      <SelectField
        label={words.costing}
        hint={words.costingHint}
        width="choice"
        value={picked}
        onChange={(event) => {
          setPicked(event.target.value);
        }}
      >
        {COSTING_METHODS.map((each) => (
          <option key={each} value={each}>
            {words.methods[each] ?? each}
          </option>
        ))}
      </SelectField>
    </Form>
  );
}

function CodesForm({ groupId, company, onSaved }: { readonly groupId: string; readonly company: Company; readonly onSaved: (text: string) => void }) {
  const words = t.accounts;
  const [codes, setCodes] = useState<Record<Account, string>>({ stock: company.accounts?.stock ?? '', purchases: company.accounts?.purchases ?? '', waste: company.accounts?.waste ?? '', lostInTransit: company.accounts?.lostInTransit ?? '' });
  const [problems, setProblems] = useState<Partial<Record<Account, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const found: Partial<Record<Account, Problem>> = {};
    for (const account of ACCOUNTS) {
      const code = codes[account].trim();
      if (code.length === 0 || code.length > MOST_ACCOUNT_CODE_CHARS || !CODE.test(code)) found[account] = fieldProblem(words.problem);
    }
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'set-ledger-accounts', { legalEntityId: company.legalEntityId, accounts: { stock: codes.stock.trim(), purchases: codes.purchases.trim(), waste: codes.waste.trim(), lostInTransit: codes.lostInTransit.trim() } });
    setBusy(false);
    if (issued.kind === 'done') onSaved(words.codesSaved(company.name));
    else setFailure(issued.words);
  };

  return (
    <Form label={words.codes} onSubmit={() => void save()} submit={words.saveCodes} busy={busy} busyLabel={t.common.saving} failure={failure}>
      {ACCOUNTS.map((account) => (
        <TextField
          key={account}
          label={words[account]}
          hint={words.codeHint}
          width="short"
          autoComplete="off"
          maxLength={MOST_ACCOUNT_CODE_CHARS}
          value={codes[account]}
          error={problems[account]}
          onChange={(event) => {
            setCodes({ ...codes, [account]: event.target.value });
          }}
        />
      ))}
    </Form>
  );
}
