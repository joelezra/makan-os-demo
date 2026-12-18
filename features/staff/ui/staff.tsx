import { useEffect, useState } from 'react';
import {
  Button,
  ChoiceField,
  Confirm,
  DetailFacts,
  DetailSection,
  DetailSheet,
  Form,
  Notice,
  RecordTable,
  Screen,
  SelectField,
  SheetBody,
  Text,
  TextField,
  Toolbar,
  Unanswered,
  addStaffAccount,
  canIssue,
  canList,
  command,
  currentStaff,
  fieldProblem,
  newCommandId,
  reader,
  rowsOf,
  sayNoAnswer,
  staffAccounts,
  toSignIn,
  useSlotLines,
  type Confirmed,
  type PageProps,
  type Problem,
  type SectionLines,
  type ShownRow,
  type SignedIn,
} from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import type { routes } from '../domain/values.ts';
import { isStaffRefusal, t } from './strings.ts';

const FEATURE = 'staff';
const staffReads = reader<typeof feature>(FEATURE);
const words = t.page;

type Role = SignedIn['role'];
type Account = ShownRow<typeof feature, 'staff-list'>;
type Holder = 'outlet-manager' | 'warehouse-manager';

const ROLES: readonly Role[] = ['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager'];

const holds = (role: Account['role']): role is Holder => role === 'outlet-manager' || role === 'warehouse-manager';

const manages = (by: Role, role: Account['role']): boolean => by === 'owner' || (by === 'operations-manager' && holds(role));

const heldBy = (account: Account): readonly string[] => (account.role === 'warehouse-manager' ? account.stockLocationIds : account.outletIds);

interface Picker {
  readonly label: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
}

function pickerFor(role: Holder, sections: readonly SectionLines<'staff places'>[]): Picker {
  const offered = sections.flatMap((section) => (section.lines === 'failed' ? [] : section.lines.filter((line) => line.role === role).map((line) => ({ section, line }))));
  return { label: offered[0]?.section.label ?? words.holdsOf[role], options: offered.map(({ line }) => ({ value: line.placeId, label: line.placeName })) };
}

type Said = { readonly tone: 'info' | 'error'; readonly line: string };

type Answered = { readonly kind: 'done' } | { readonly kind: 'leaving' } | { readonly kind: 'stay'; readonly line: string };

function sayAnswer(outcome: string, refusal: string | undefined): Answered {
  if (outcome === 'accepted' || outcome === 'added') return { kind: 'done' };
  if (outcome === 'unauthenticated' || outcome === 'not allowed') {
    toSignIn();
    return { kind: 'leaving' };
  }
  if (outcome === 'invalid') return { kind: 'stay', line: words.invalid };
  if (outcome === 'refused' && refusal !== undefined && isStaffRefusal(refusal)) return { kind: 'stay', line: words.refused[refusal] };
  return { kind: 'stay', line: words.failed };
}

async function issue(groupId: string, name: string, body: object): Promise<Answered> {
  const answer = await command(groupId, FEATURE, name, body, newCommandId());
  return sayAnswer(answer.outcome, answer.outcome === 'refused' ? answer.refusal : undefined);
}

function PlacesField({ role, sections, value, onValue, error }: { readonly role: Account['role']; readonly sections: readonly SectionLines<'staff places'>[]; readonly value: readonly string[]; readonly onValue: (value: readonly string[]) => void; readonly error: Problem | undefined }) {
  if (!holds(role)) return null;
  const picker = pickerFor(role, sections);
  if (picker.options.length === 0) return <Notice tone="warning">{words.nothingToPick[role]}</Notice>;
  return <ChoiceField legend={picker.label} look="list" multiple options={picker.options} value={value} onValue={onValue} error={error} />;
}

function AddAccount({ groupId, by, sections, onAdded }: { readonly groupId: string; readonly by: Role; readonly sections: readonly SectionLines<'staff places'>[]; readonly onAdded: () => void }) {
  const roles = ROLES.filter((role) => manages(by, role));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>(roles.includes('outlet-manager') ? 'outlet-manager' : (roles[0] ?? 'outlet-manager'));
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const submit = async () => {
    if (holds(role) && picked.length === 0) {
      setProblem(fieldProblem(words.pickOne));
      return;
    }
    setBusy(true);
    setFailure(undefined);
    try {
      const answer = await addStaffAccount(groupId, { email: email.trim(), password, role, outletIds: role === 'outlet-manager' ? picked : [], stockLocationIds: role === 'warehouse-manager' ? picked : [] });
      const said = sayAnswer(answer.outcome, answer.outcome === 'refused' ? answer.refusal : undefined);
      if (said.kind === 'stay') setFailure(said.line);
      if (said.kind === 'done') onAdded();
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetBody>
      <Text tone="muted">{words.addLead}</Text>
      <Form onSubmit={() => void submit()} submit={words.add} busy={busy} busyLabel={words.saving} failure={failure}>
        <TextField
          label={words.email}
          type="email"
          autoComplete="off"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        <TextField
          label={words.password}
          hint={words.passwordHint}
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
        <SelectField
          label={words.role}
          value={role}
          onChange={(event) => {
            setRole(event.target.value as Role);
            setPicked([]);
            setProblem(undefined);
          }}
        >
          {roles.map((each) => (
            <option key={each} value={each}>
              {words.roles[each]}
            </option>
          ))}
        </SelectField>
        <PlacesField
          role={role}
          sections={sections}
          value={picked}
          onValue={(next) => {
            setPicked(next);
            setProblem(undefined);
          }}
          error={problem}
        />
      </Form>
    </SheetBody>
  );
}

function ChangeRole({ groupId, by, account, sections, onSaved }: { readonly groupId: string; readonly by: Role; readonly account: Account; readonly sections: readonly SectionLines<'staff places'>[]; readonly onSaved: () => void }) {
  const roles = ROLES.filter((role) => manages(by, role));
  const [role, setRole] = useState<Account['role']>(roles.some((each) => each === account.role) ? account.role : (roles[0] ?? account.role));
  const [picked, setPicked] = useState<readonly string[]>(heldBy(account));
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const submit = async () => {
    if (holds(role) && picked.length === 0) {
      setProblem(fieldProblem(words.pickOne));
      return;
    }
    setBusy(true);
    setFailure(undefined);
    try {
      const { staffId } = account;
      const said =
        role !== account.role
          ? await issue(groupId, 'set-staff-role', { staffId, role, outletIds: role === 'outlet-manager' ? picked : [], stockLocationIds: role === 'warehouse-manager' ? picked : [] })
          : role === 'outlet-manager'
            ? await issue(groupId, 'set-staff-outlets', { staffId, outletIds: picked })
            : role === 'warehouse-manager'
              ? await issue(groupId, 'set-staff-stock-locations', { staffId, stockLocationIds: picked })
              : ({ kind: 'done' } as const);
      if (said.kind === 'stay') setFailure(said.line);
      if (said.kind === 'done') onSaved();
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <DetailSection title={words.change}>
      <Text tone="muted">{words.changeLead}</Text>
      <Form onSubmit={() => void submit()} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure}>
        <SelectField
          label={words.role}
          value={role}
          onChange={(event) => {
            const next = event.target.value as Role;
            setRole(next);
            setPicked(next === account.role ? heldBy(account) : []);
            setProblem(undefined);
          }}
        >
          {roles.map((each) => (
            <option key={each} value={each}>
              {words.roles[each]}
            </option>
          ))}
        </SelectField>
        <PlacesField
          role={role}
          sections={sections}
          value={picked}
          onValue={(next) => {
            setPicked(next);
            setProblem(undefined);
          }}
          error={problem}
        />
      </Form>
    </DetailSection>
  );
}

function EndAccount({ groupId, account, onEnded }: { readonly groupId: string; readonly account: Account; readonly onEnded: () => void }) {
  const end = async (): Promise<Confirmed> => {
    const said = await issue(groupId, 'end-staff', { staffId: account.staffId });
    if (said.kind === 'leaving') return { leaving: true };
    if (said.kind === 'stay') return { stay: said.line };
    onEnded();
    return { close: { tone: 'info', line: words.endedSaid } };
  };
  return (
    <DetailSection title={words.end}>
      <Confirm acts={[{ key: 'end', label: words.end, ask: words.endAsk, yes: words.end }]} keep={words.keep} busy={words.ending} onConfirm={end} />
    </DetailSection>
  );
}

/**
 * `/staff` (routes.staff): the group's staff accounts, for an owner or an
 * operations manager (fnb-pos docs/spec/staff-roles.md section 3). Each
 * account shows its email (the staff accounts list, the one answer an email
 * leaves in), its role and what it holds; the outlets and warehouses
 * come from the features that keep them, through the `staff places` slot,
 * so this page imports neither. Adding an account goes through the sign-in
 * route (the email and password never ride a command, R12); a change of
 * role, outlets or warehouses, and an end, through the staff commands. An
 * operations manager adds, changes and ends only an outlet manager or a
 * warehouse manager (R-037); the decider holds every rule again.
 */
export default function StaffPage({ groupId }: PageProps<typeof routes.staff>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [accounts, setAccounts] = useState<readonly Account[] | null>();
  const [emails, setEmails] = useState<ReadonlyMap<string, string> | null>();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const sections = useSlotLines('staff places', { groupId });

  const loadEmails = async () => {
    try {
      setEmails(new Map((await staffAccounts(groupId)).map((account) => [account.staffId, account.email])));
    } catch {
      setEmails(null);
    }
  };

  const load = async () => {
    void loadEmails();
    try {
      const answer = await staffReads.show(groupId, 'staff-list');
      if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      setAccounts(rowsOf(answer));
    } catch {
      setAccounts(null);
    }
  };

  useEffect(() => {
    void currentStaff().then(setStaff);
    void load();
  }, [groupId]);

  const names = new Map((sections ?? []).flatMap((section) => (section.lines === 'failed' ? [] : section.lines.map((line) => [line.placeId, line.placeName] as const))));
  const failed = (sections ?? []).filter((section) => section.lines === 'failed');
  const by = staff?.role;
  const nameOf = (account: Account) => {
    const email = emails?.get(account.staffId);
    if (account.staffId === staff?.staffId) return email === undefined ? words.you : words.yours(email);
    return email ?? words.account(account.staffId.slice(-4));
  };
  const holdsOf = (account: Account) => (holds(account.role) ? heldBy(account).map((id) => names.get(id) ?? id).join(', ') : words.everyOutlet);
  const statusOf = (account: Account) => (account.endedAt === null ? words.active : words.ended);
  const open = accounts?.find((account) => account.staffId === openId) ?? null;
  const mayChange = (account: Account) => by !== undefined && account.endedAt === null && account.staffId !== staff?.staffId && manages(by, account.role);
  const mayAdd = by !== undefined && canIssue(staff, FEATURE, 'add-staff');

  const done = (line: string) => {
    setSaid({ tone: 'info', line });
    setAdding(false);
    setOpenId(null);
    void load();
  };

  return (
    <Screen kind="office" configures wide title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {accounts === null && <Notice tone="error">{words.loadFailed}</Notice>}
      {accounts !== null && emails === null && <Notice tone="warning">{words.emailsFailed}</Notice>}
      {failed.map((section) => (
        <Notice key={section.feature} tone="warning">
          {words.couldNotRead(section.label)}
        </Notice>
      ))}
      {said !== null && <Notice tone={said.tone}>{said.line}</Notice>}
      {mayAdd && canList(staff, FEATURE, 'staff-list') && (
        <Toolbar>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setSaid(null);
              setAdding(true);
            }}
          >
            {words.add}
          </Button>
        </Toolbar>
      )}
      {accounts !== undefined && accounts !== null && accounts.length === 0 && <Text tone="muted">{words.none}</Text>}
      {accounts !== undefined && accounts !== null && accounts.length > 0 && (
        <RecordTable
          rows={accounts}
          keyOf={(account) => account.staffId}
          selected={openId}
          open={{
            label: nameOf,
            onOpen: (account) => {
              setSaid(null);
              setOpenId(account.staffId);
            },
          }}
          columns={[
            { label: words.columns.account, cell: nameOf },
            { label: words.columns.role, cell: (account) => words.roles[account.role] },
            { label: words.columns.holds, cell: holdsOf, wrap: true },
            { label: words.columns.status, cell: statusOf },
          ]}
        />
      )}
      <DetailSheet
        open={adding}
        onClose={() => {
          setAdding(false);
        }}
        title={words.add}
      >
        {by !== undefined && sections !== null && (
          <AddAccount
            groupId={groupId}
            by={by}
            sections={sections}
            onAdded={() => {
              done(words.added);
            }}
          />
        )}
      </DetailSheet>
      <DetailSheet
        open={open !== null}
        onClose={() => {
          setOpenId(null);
        }}
        title={open === null ? '' : nameOf(open)}
      >
        {open !== null && (
          <>
            <DetailSection title={words.columns.account}>
              <DetailFacts
                items={[
                  { label: words.columns.role, value: words.roles[open.role] },
                  { label: words.columns.holds, value: holdsOf(open) },
                  { label: words.columns.status, value: statusOf(open) },
                ]}
              />
            </DetailSection>
            {mayChange(open) && by !== undefined && sections !== null && (
              <ChangeRole
                key={open.staffId}
                groupId={groupId}
                by={by}
                account={open}
                sections={sections}
                onSaved={() => {
                  done(words.saved);
                }}
              />
            )}
            {mayChange(open) && (
              <EndAccount
                groupId={groupId}
                account={open}
                onEnded={() => {
                  done(words.endedSaid);
                }}
              />
            )}
          </>
        )}
      </DetailSheet>
    </Screen>
  );
}
