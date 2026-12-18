import { createElement } from 'react';
import { DemoButtons, DemoGroup, bindScreens, heldEvents, useDemoScanner, type DemoCloudAnswer, type DemoCloudPlace, type DemoCloudRequest } from '@makan/station/kit';
import { BillRewardsOffered, IdentifyMember, MemberIdentified, OfferBillRewards, feature } from '../domain/index.ts';
import { amountsOn, type ProgrammeRulesView } from '../domain/values.ts';

/** The member the laptop kiosk's emulated cloud knows: test data only, never a live member. */
const DEMO_MEMBER = { memberId: '0192a1b2-0000-7000-8000-0000000a0014', memberNumber: 100014 } as const;

/**
 * The passes the demo panel scans (test data, shaped as the member page's QR
 * carries one): the demo member, a pass nobody holds, and one the cloud never
 * answers (as with no network).
 */
export const DEMO_PASSES = {
  member: 'demo-member-pass-km-test-000100014',
  unknown: 'demo-member-pass-km-test-000000000',
  noAnswer: 'demo-member-pass-km-test-000009999',
} as const;

const DEMO_CASHBACK_CODE = 'DEM0CASHBK';

const DEMO_PROGRAMME = {
  rounding: 'up',
  collectHours: 24,
  capPerBillSen: null,
  tiers: [
    { tierId: '0192a1b2-0000-7000-8000-0000000a0e01', name: { en: 'Tier 1' }, fromSpendSen: 0, gives: [{ kind: 'cashback', rateBp: 50 }] },
    { tierId: '0192a1b2-0000-7000-8000-0000000a0e02', name: { en: 'Tier 2' }, fromSpendSen: 50_000, gives: [{ kind: 'cashback', rateBp: 150 }] },
  ],
} as const satisfies ProgrammeRulesView;

function demoCloud(request: DemoCloudRequest, at: DemoCloudPlace): DemoCloudAnswer | undefined {
  if (request.kind === OfferBillRewards.kind) return demoRewards(request, at);
  if (request.kind !== IdentifyMember.kind) return undefined;
  const { pass, draftId } = request.body as { readonly pass?: unknown; readonly draftId?: string };
  if (pass === DEMO_PASSES.noAnswer) return undefined;
  if (pass !== DEMO_PASSES.member) return { outcome: 'refused', refusal: 'unknown member pass' };
  const payload = { identificationId: request.commandId, ...DEMO_MEMBER, stationId: at.stationId, draftId: draftId ?? null };
  return { outcome: 'accepted', events: heldEvents(at.groupId, '2026-11-18T09:00:00+08:00', 12, [{ event: MemberIdentified, payload, outlet: { outletId: at.outletId, businessDay: at.businessDay } }]) };
}

function demoRewards(request: DemoCloudRequest, at: DemoCloudPlace): DemoCloudAnswer {
  const { billId, receiptNumber, paidSen } = request.body as { readonly billId: string; readonly receiptNumber: string; readonly paidSen: number };
  const amounts = amountsOn(DEMO_PROGRAMME, paidSen);
  if (amounts.every((amount) => amount.cashbackSen === 0)) return { outcome: 'refused', refusal: 'nothing to earn' };
  const { rounding, capPerBillSen, collectHours } = DEMO_PROGRAMME;
  const payload = { billId, receiptNumber, stationId: at.stationId, paidSen, currency: 'MYR', programmeId: '0192a1b2-0000-7000-8000-0000000a0e00', revision: 1, rounding, capPerBillSen, promisedSen: amounts[0]?.cashbackSen ?? 0, amounts, collectHours, collectUntil: '2026-11-19T09:00:00.000+08:00', test: true, keyId: 1, codeKey: '0'.repeat(64) };
  return { outcome: 'accepted', events: heldEvents(at.groupId, '2026-11-18T09:00:00+08:00', 13, [{ event: BillRewardsOffered, payload, outlet: { outletId: at.outletId, businessDay: at.businessDay } }]), minted: [DEMO_CASHBACK_CODE] };
}

/** Demo panel only: scan one of the demo passes, to see what the kiosk shows for a member, a pass nobody holds, or no answer from the cloud. */
function MemberQrControls() {
  const scan = useDemoScanner();
  if (scan === undefined) return null;
  return createElement(
    DemoGroup,
    { title: 'Member QR (emulated cloud)' },
    createElement(DemoButtons, {
      columns: 1,
      choices: [
        { value: DEMO_PASSES.member, label: 'Member 100014' },
        { value: DEMO_PASSES.unknown, label: 'Pass nobody holds' },
        { value: DEMO_PASSES.noAnswer, label: 'Cloud does not answer' },
      ],
      onChoose: (code: string) => {
        scan(code);
      },
    }),
  );
}

/** CRM has no kiosk screen of its own: on a test outlet's laptop kiosk it answers its own cloud commands for the emulated cloud, and gives the demo panel its member passes. */
export const station = bindScreens(feature.name, {}, {}, { demoCloud, demo: MemberQrControls });
