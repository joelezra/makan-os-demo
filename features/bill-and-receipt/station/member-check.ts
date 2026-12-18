import { useCallback } from 'react';
import { useBinding, useCloudCommand, useNewCommandId } from '@makan/station/kit';
import { identifyAtKiosk } from '../../crm/domain/index.ts';
import type { MemberMark } from './order-state.ts';

/** What checking a scanned member QR came to: the member (with what the chip says), a pass nobody holds, or no answer from the cloud (the order goes on as a guest's). */
export type MemberQrCheck = { readonly kind: 'member'; readonly mark: MemberMark } | { readonly kind: 'unknown pass' } | { readonly kind: 'cannot check' };

/** A test outlet's kiosk with no cloud link (the laptop demo): a member QR is a demo member, with no number, as before station sync. */
const DEMO_MEMBER: MemberMark = { number: null };

/**
 * Check a scanned member QR with the cloud's CRM (fnb-pos
 * docs/spec/station-sync.md section 4): the kiosk runs `identify member` as
 * itself, for the order's draft, under a fresh command id, online only; the
 * identification is what it lists and holds the member's vouchers by. The member's number comes
 * back for the chip; a pass nobody holds is told apart; with no cloud, no
 * answer or any other refusal the kiosk cannot check members now, and the
 * order goes on as a guest's. A live kiosk never takes a member without the
 * cloud's answer; only a test outlet with no cloud link has the demo member.
 * The pass goes only into the request, never into a log, a screen or the order.
 */
export function useMemberQrCheck(): (pass: string, draftId: string | undefined) => Promise<MemberQrCheck> {
  const cloud = useCloudCommand();
  const newCommandId = useNewCommandId();
  const { trading } = useBinding();
  return useCallback(
    async (pass, draftId) => {
      if (cloud === undefined && trading.mode === 'test') return { kind: 'member', mark: DEMO_MEMBER };
      const answer = await identifyAtKiosk(cloud, pass, newCommandId(), draftId);
      switch (answer.outcome) {
        case 'member':
          return { kind: 'member', mark: { number: answer.memberNumber, identificationId: answer.identificationId } };
        case 'unknown pass':
          return { kind: 'unknown pass' };
        case 'guest':
          return { kind: 'cannot check' };
      }
    },
    [cloud, newCommandId, trading.mode],
  );
}
