import { useRef, useState } from 'react';
import {
  Confirm,
  Form,
  Notice,
  Screen,
  Section,
  SelectField,
  ShareLink,
  Stat,
  Table,
  Text,
  TextField,
  ToSignIn,
  Unanswered,
  fieldProblem,
  marketFormat,
  newCommandId,
  newSecret,
  sayNoAnswer,
  useShown,
  useStaffSession,
  type Confirmed,
  type PageProps,
  type Problem,
} from '@makan/command-center/kit';
import { href } from '@makan/contracts/client';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { SIGN_UP_LINK_DAYS, SIGN_UP_TOKEN_PARAM, routes } from '../domain/values.ts';
import { crew, crewSends, organisation, type CrewMemberRow } from './reads.ts';
import { newPin, secretHash } from './secrets.ts';
import { t } from './strings.ts';

type Act = 'admit' | 'decline' | 'end' | 'unlock';
type Made = { readonly link: string; readonly pin: string } | null;

const format = marketFormat();
const nameOf = (row: CrewMemberRow): string => row.identity?.name ?? t.members.unnamed;

/**
 * `/crew/members` (routes.crewMembers): a manager's crew at the outlets they
 * hold. Who waits on approval (approve or decline), who works (end), who left;
 * and the sign-up links: make one for an outlet, its token and PIN made here
 * and shown once (the token's hash goes to the cloud, and the PIN, which the
 * cloud keys before anything keeps it), or close one. Unlock is offered on
 * every working crew member: whether wrong PINs locked one is kept off the
 * events, so a manager unlocks when told, and is told when it was not locked.
 */
export default function CrewMembersPage({ groupId }: PageProps<typeof routes.crewMembers>) {
  const words = t.members;
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const members = useShown(crew, groupId, 'crew-members');
  const links = useShown(crew, groupId, 'crew-sign-up-links');
  const outlets = useShown(organisation, groupId, ORGANISATION.outlets, { limit: 500 });
  const outletName = (outletId: string): string => outlets.rows.find((outlet) => outlet.outletId === outletId)?.name ?? '';
  const pending = useRef(new Map<string, string>());

  const act = async (key: Act, row: CrewMemberRow): Promise<Confirmed> => {
    const slot = `${key}:${row.crewMemberId}`;
    const commandId = pending.current.get(slot) ?? newCommandId();
    pending.current.set(slot, commandId);
    const body = { crewMemberId: row.crewMemberId, outletId: row.outletId };
    const options = { rereads: ['crew-members' as const] };
    const answer =
      key === 'admit' ? await crewSends.issue(groupId, 'admit crew member', body, commandId, options) : key === 'decline' ? await crewSends.issue(groupId, 'decline crew member', body, commandId, options) : key === 'unlock' ? await crewSends.issue(groupId, 'unlock crew member', body, commandId, options) : await crewSends.issue(groupId, 'end crew member', body, commandId, options);
    if (answer instanceof Unanswered) return { stay: sayNoAnswer(answer) };
    pending.current.delete(slot);
    if (answer.outcome === 'unauthenticated') return { leaving: true };
    if (answer.outcome !== 'accepted' && answer.outcome !== 'refused') return { stay: words.actFailed };
    members.reread();
    const name = nameOf(row);
    if (key === 'unlock' && answer.outcome === 'refused' && answer.refusal === 'crew member not locked') return { close: { tone: 'info', line: words.notLocked(name) } };
    return { close: { tone: 'info', line: key === 'admit' ? words.admitted(name) : key === 'decline' ? words.declined(name) : key === 'unlock' ? words.unlocked(name) : words.ended(name) } };
  };

  const confirmFor = (row: CrewMemberRow, acts: readonly Act[]) => {
    const name = nameOf(row);
    const all = {
      admit: { key: 'admit' as const, label: words.admit, ask: words.askAdmit(name), yes: words.admit },
      decline: { key: 'decline' as const, label: words.decline, ask: words.askDecline(name), yes: words.decline },
      end: { key: 'end' as const, label: words.end, ask: words.askEnd(name), yes: words.end },
      unlock: { key: 'unlock' as const, label: words.unlock, ask: words.askUnlock(name), yes: words.unlock },
    };
    return <Confirm acts={acts.map((key) => all[key])} keep={words.keep} busy={words.saving} onConfirm={(key) => act(key, row)} />;
  };

  const columns = [
    { label: words.name, cell: (row: CrewMemberRow) => ({ text: nameOf(row) }) },
    { label: words.phone, cell: (row: CrewMemberRow) => ({ text: row.identity?.phone ?? '', tone: 'figures' as const }) },
    { label: words.outlet, cell: (row: CrewMemberRow) => ({ text: outletName(row.outletId) }) },
    { label: words.signedUp, cell: (row: CrewMemberRow) => ({ text: format.date(row.registeredAt), tone: 'figures' as const }) },
  ];
  const waiting = members.rows.filter((row) => row.status === 'pending');
  const working = members.rows.filter((row) => row.status === 'admitted');
  const left = members.rows.filter((row) => row.status === 'declined' || row.status === 'ended');

  return (
    <Screen kind="office" wide title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {members.state === 'signed out' && <ToSignIn />}
      {members.state === 'failed' && <Notice tone="error">{words.loadFailed}</Notice>}
      {outlets.state === 'rows' && outlets.rows.length === 0 && <Notice tone="info">{words.noOutlets}</Notice>}
      <Section title={words.waiting}>
        {waiting.length === 0 ? <Text tone="muted">{words.noneWaiting}</Text> : <Table columns={[...columns, { label: '', cell: (row) => ({ text: confirmFor(row, ['admit', 'decline']) }) }]} rows={waiting} keyOf={(row) => row.crewMemberId} rowTestId="crew-waiting" />}
      </Section>
      <Section title={words.working}>
        {working.length === 0 ? <Text tone="muted">{words.noneWorking}</Text> : <Table columns={[...columns, { label: '', cell: (row) => ({ text: confirmFor(row, ['unlock', 'end']) }) }]} rows={working} keyOf={(row) => row.crewMemberId} rowTestId="crew-working" />}
      </Section>
      <SignUpLinks groupId={groupId} outlets={outlets.rows} links={links.rows} outletName={outletName} reread={links.reread} />
      {left.length > 0 && (
        <Section title={words.left} look="plain">
          <Table columns={[...columns, { label: words.status, cell: (row) => ({ text: words.statuses[row.status], tone: 'muted' }) }]} rows={left} keyOf={(row) => row.crewMemberId} />
        </Section>
      )}
    </Screen>
  );
}

interface LinkRow {
  readonly linkId: string;
  readonly outletId: string;
  readonly openUntil: string;
  readonly ended: boolean;
  readonly locked: boolean;
}

function SignUpLinks({ groupId, outlets, links, outletName, reread }: { readonly groupId: string; readonly outlets: readonly { readonly outletId: string; readonly name: string }[]; readonly links: readonly LinkRow[]; readonly outletName: (outletId: string) => string; readonly reread: () => void }) {
  const words = t.links;
  const [outletId, setOutletId] = useState('');
  const [days, setDays] = useState(String(SIGN_UP_LINK_DAYS.default));
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [made, setMade] = useState<Made>(null);
  const chosen = outletId === '' ? (outlets[0]?.outletId ?? '') : outletId;
  const now = Date.now();
  const open = links.filter((link) => !link.ended && Date.parse(link.openUntil) > now);

  const make = async () => {
    const count = Number(days);
    if (!Number.isInteger(count) || count < SIGN_UP_LINK_DAYS.min || count > SIGN_UP_LINK_DAYS.max) {
      setProblem(fieldProblem(words.daysInvalid(SIGN_UP_LINK_DAYS.min, SIGN_UP_LINK_DAYS.max)));
      return;
    }
    if (chosen === '') return;
    setBusy(true);
    setFailure(undefined);
    setMade(null);
    const linkId = newCommandId();
    const token = newSecret();
    const pin = newPin();
    const tokenHash = await secretHash('sign-up link', '', token);
    const answer = await crewSends.issue(groupId, 'add crew sign-up link', { linkId, outletId: chosen, tokenHash, pin, days: count }, linkId, { rereads: ['crew-sign-up-links'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    if (answer.outcome !== 'accepted') {
      setFailure(words.makeFailed);
      return;
    }
    setMade({ link: `${window.location.origin}${href(routes.crewJoin, { groupId }, { [SIGN_UP_TOKEN_PARAM]: token })}`, pin });
    reread();
  };

  const close = async (link: LinkRow): Promise<Confirmed> => {
    const answer = await crewSends.issue(groupId, 'end crew sign-up link', { linkId: link.linkId, outletId: link.outletId }, newCommandId(), { rereads: ['crew-sign-up-links'] });
    if (answer instanceof Unanswered) return { stay: sayNoAnswer(answer) };
    if (answer.outcome === 'unauthenticated') return { leaving: true };
    if (answer.outcome !== 'accepted' && answer.outcome !== 'refused') return { stay: t.members.actFailed };
    reread();
    return { close: { tone: 'info', line: words.closed } };
  };

  return (
    <Section title={words.title} lead={words.lead}>
      {outlets.length > 0 && (
        <Form onSubmit={() => void make()} submit={words.make} busy={busy} busyLabel={words.making} failure={failure} submitVariant="secondary">
          {outlets.length > 1 && (
            <SelectField
              label={words.outlet}
              value={chosen}
              onChange={(event) => {
                setOutletId(event.target.value);
              }}
            >
              {outlets.map((outlet) => (
                <option key={outlet.outletId} value={outlet.outletId}>
                  {outlet.name}
                </option>
              ))}
            </SelectField>
          )}
          <TextField
            label={words.days}
            hint={words.daysHint(SIGN_UP_LINK_DAYS.min, SIGN_UP_LINK_DAYS.max)}
            error={problem}
            width="short"
            inputMode="numeric"
            value={days}
            onChange={(event) => {
              setDays(event.target.value);
              setProblem(undefined);
            }}
          />
        </Form>
      )}
      {made !== null && (
        <>
          <Notice tone="info">{words.made}</Notice>
          <ShareLink link={made.link} testId="crew-sign-up-link" words={{ copy: words.copy, copied: words.copied, failed: words.copyFailed }} />
          <Stat label={words.pin} value={made.pin} />
        </>
      )}
      {open.length === 0 ? (
        <Text tone="muted">{words.none}</Text>
      ) : (
        <Table
          columns={[
            { label: t.members.outlet, cell: (link: LinkRow) => ({ text: outletName(link.outletId), ...(link.locked ? { note: words.lockedNote } : {}) }) },
            { label: words.open, cell: (link: LinkRow) => ({ text: words.openUntil(format.dateTime(link.openUntil)), tone: 'figures' }) },
            { label: '', cell: (link: LinkRow) => ({ text: <Confirm acts={[{ key: 'close', label: words.close, ask: words.askClose, yes: words.close }]} keep={t.members.keep} busy={t.members.saving} onConfirm={() => close(link)} /> }) },
          ]}
          rows={open}
          keyOf={(link) => link.linkId}
          rowTestId="crew-sign-up-links"
        />
      )}
    </Section>
  );
}
