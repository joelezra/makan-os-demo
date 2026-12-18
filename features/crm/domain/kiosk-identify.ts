import type { RecordId } from '@makan/contracts';
import { IdentifyMember, type MemberNumber } from './commands.ts';
import { MemberIdentified } from './events.ts';

/**
 * A cloud command a kiosk runs as itself, online only (the cloud link seam's
 * `command`, station sync): never throws; `failed` when no answer came.
 */
export type CloudCommandRun = (request: { readonly feature: string; readonly kind: string; readonly body: unknown; readonly commandId: string }) => Promise<
  | { readonly outcome: 'accepted'; readonly events: readonly { readonly kind: string; readonly kindVersion: number; readonly payload: unknown }[]; readonly minted?: readonly string[] }
  | { readonly outcome: 'refused'; readonly refusal: string }
  | { readonly outcome: 'failed'; readonly cause: string }
>;

/** What a member scan at the kiosk came to: the member and their number (null for one numbered before numbers existed), a pass nobody holds, or a guest order. */
export type KioskIdentified = { readonly outcome: 'member'; readonly memberId: RecordId; readonly memberNumber: MemberNumber | null; readonly identificationId: string } | { readonly outcome: 'unknown pass' } | { readonly outcome: 'guest' };

/**
 * A member scan at the kiosk (fnb-pos docs/spec/station-sync.md section 4):
 * the kiosk asks the cloud once, under its own command id, so a retry is a
 * replay. With no cloud, no answer, or any refusal but an unknown pass, the
 * order goes on as a guest's (Joel 2026-11-18: an offline kiosk takes a guest
 * order, even when a member scans their QR). Scanned for a draft, the
 * identification is bound to it: what the kiosk lists and holds the member's
 * vouchers by. The pass never leaves this call but in the request.
 */
export async function identifyAtKiosk(run: CloudCommandRun | undefined, pass: string, commandId: string, draftId?: string): Promise<KioskIdentified> {
  if (run === undefined) return { outcome: 'guest' };
  const answer = await run({ feature: 'crm', kind: IdentifyMember.kind, body: { pass, ...(draftId !== undefined && { draftId }) }, commandId });
  if (answer.outcome === 'refused') return answer.refusal === 'unknown member pass' ? { outcome: 'unknown pass' } : { outcome: 'guest' };
  if (answer.outcome === 'failed') return { outcome: 'guest' };
  const event = answer.events.find((held) => held.kind === MemberIdentified.kind);
  const payload = event === undefined || event.kindVersion === MemberIdentified.kindVersion ? event?.payload : safely(() => MemberIdentified.upcast[event.kindVersion]?.(event.payload));
  const read = MemberIdentified.payload.safeParse(payload);
  return read.success ? { outcome: 'member', memberId: read.data.memberId, memberNumber: read.data.memberNumber, identificationId: read.data.identificationId } : { outcome: 'guest' };
}

function safely(upcast: () => unknown): unknown {
  try {
    return upcast();
  } catch {
    return undefined;
  }
}
