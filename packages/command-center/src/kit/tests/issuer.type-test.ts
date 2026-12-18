import { Unanswered, issuer, reader, sayRefusal, type IssueRefusal, type SignedIn } from '../index.ts';
import type { probe } from './probe-feature.ts';

const sends = issuer<typeof probe>('probe');
const reads = reader<typeof probe>('probe');
const group = '0192a1b2-0000-7000-8000-0000000000b5';
const member = '0192a1b2-0000-7000-8000-0000000000a1';

export async function declared(staff: SignedIn | null): Promise<string> {
  const answer = await sends.issue(group, 'mute reminders', { memberId: member, channel: 'sms' }, 'id', { rereads: ['diners'] });
  if (answer instanceof Unanswered) return answer.why;
  if (answer.outcome !== 'refused') return answer.outcome;
  const known: string = answer.refusal === 'already muted' || answer.refusal === 'diner gone' ? answer.refusal : sayRefusal(answer.refusal);
  return `${known} ${String(sends.canIssue(staff, 'mute reminders'))} ${String(reads.canList(staff, 'diners'))}`;
}

export async function undeclaredCommand(): Promise<void> {
  // @ts-expect-error B5 a command the manifest does not declare
  await sends.issue(group, 'mute-reminders', { memberId: member, channel: 'sms' }, 'id');
  // @ts-expect-error B5 canIssue names a declared command only
  sends.canIssue(null, 'forget diner');
}

export async function undeclaredProjection(staff: SignedIn | null): Promise<void> {
  // @ts-expect-error B5 a reread of a projection the manifest does not declare
  await sends.issue(group, 'mute reminders', { memberId: member, channel: 'sms' }, 'id', { rereads: ['member'] });
  // @ts-expect-error B5 canList names a declared projection only
  reads.canList(staff, 'member');
}

export async function missingField(): Promise<void> {
  // @ts-expect-error B5 a body without its channel
  await sends.issue(group, 'mute reminders', { memberId: member }, 'id');
  // @ts-expect-error B5 a body field of the wrong kind
  await sends.issue(group, 'mute reminders', { memberId: member, channel: 'post' }, 'id');
}

export async function refusalNotDeclared(): Promise<boolean> {
  const answer = await sends.issue(group, 'mute reminders', { memberId: member, channel: 'email' }, 'id');
  if (answer instanceof Unanswered || answer.outcome !== 'refused') return false;
  // @ts-expect-error B5 'not allowed' is an outcome, never one of this command's refusals
  return answer.refusal === 'not allowed';
}

export function unansweredFirst(answer: Awaited<ReturnType<typeof sends.issue>>): string {
  // @ts-expect-error F5 an issue may settle Unanswered, which has no outcome: the page says it first
  const outcome: string = answer.outcome;
  return outcome;
}

export async function onlyDeclaredRefusals(): Promise<string> {
  const answer = await sends.issue(group, 'mute reminders', { memberId: member, channel: 'email' }, 'id');
  if (answer instanceof Unanswered || answer.outcome !== 'refused') return '';
  const words: Record<'already muted' | 'diner gone', string> = { 'already muted': 'Already muted.', 'diner gone': 'Gone.' };
  // @ts-expect-error B14 a page handling only the declared refusals misses the runtime's
  const declaredOnly: 'already muted' | 'diner gone' = answer.refusal;
  // @ts-expect-error B14 a page's words for the declared refusals alone have none for the runtime's
  const said: Record<IssueRefusal<typeof probe, 'mute reminders'>, string> = words;
  return `${said[answer.refusal]} ${declaredOnly}`;
}

export function runtimeRefusals(): readonly IssueRefusal<typeof probe, 'mute reminders'>[] {
  return ['already muted', 'diner gone', 'owner only', 'outside your outlets', 'decided at the station'];
}

export function notARuntimeRefusal(): IssueRefusal<typeof probe, 'mute reminders'> {
  // @ts-expect-error B14 'not allowed' is the gate's outcome, never a refusal an issue answers
  return 'not allowed';
}

export function declaredRefusalIsNotTheKits(refusal: IssueRefusal<typeof probe, 'mute reminders'>): string {
  // @ts-expect-error B14 the kit says only the runtime's refusals; the command's own are the page's words
  return sayRefusal(refusal);
}
