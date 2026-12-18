// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { heldEvents, type DemoCloudAnswer, type DemoCloudRequest } from '@makan/station/kit';
import { renderKiosk, renderSyncedKiosk, type RenderedKiosk, type SyncedKiosk } from '@makan/station/testing';
import { IdentifyMember, MemberIdentified } from '../../../crm/domain/index.ts';
import { copy } from '../copy.ts';

const PASS = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v4318';
const PASS_RUNS = Array.from({ length: PASS.length - 3 }, (_, at) => PASS.slice(at, at + 4));

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

/** The emulated cloud knows one member, number 100014, by PASS; any other pass is unknown. */
async function aKioskWhoseCloudKnowsPass(): Promise<SyncedKiosk> {
  const shown = await renderSyncedKiosk();
  kiosk = shown;
  shown.cloud.answerCommands(cloudThatKnowsPass(shown));
  return shown;
}

function cloudThatKnowsPass({ station }: SyncedKiosk): (request: DemoCloudRequest) => DemoCloudAnswer {
  return (request) => {
    if (request.kind !== IdentifyMember.kind) return { outcome: 'refused', refusal: 'not this command' };
    if ((request.body as { readonly pass?: string }).pass !== PASS) return { outcome: 'refused', refusal: 'unknown member pass' };
    const { outletId, businessDay } = station.context();
    if (businessDay === null) throw new Error('the kiosk has no open business day');
    const payload = { identificationId: request.commandId, memberId: '0192a1b2-0000-7000-8000-00000000a001', memberNumber: 100014, stationId: station.binding.stationId, draftId: (request.body as { readonly draftId?: string }).draftId ?? null };
    return { outcome: 'accepted', events: heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 11, [{ event: MemberIdentified, payload, outlet: { outletId, businessDay } }]) };
  };
}

async function onOrderStart(shown: SyncedKiosk): Promise<void> {
  await shown.press('start');
  await shown.press('dining-dine-in');
  expect(shown.testIDs('base-').length).toBeGreaterThan(0);
}

/** The cloud keeps its answers to the kiosk's commands until the test releases them: the returned call answers every one held, then lets the kiosk redraw. */
function holdAnswers(shown: SyncedKiosk): () => Promise<void> {
  const knows = cloudThatKnowsPass(shown);
  const held: (() => void)[] = [];
  shown.cloud.answerCommands((request) => new Promise((answer) => held.push(() => { answer(knows(request)); })));
  return async () => {
    expect(held.length).toBeGreaterThan(0);
    for (const answer of held.splice(0)) answer();
    await shown.rounds();
  };
}

/** On the order page as a guest, a soup and a spice picked and the bowl on the scale. */
async function onOrderPage(shown: SyncedKiosk): Promise<void> {
  await onOrderStart(shown);
  // A tap on a soup opens the bowl's sheet, which holds the spice levels.
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has no base');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has no spice');
  await shown.press(spice);
  shown.station.devices.scale.place(486);
  await shown.rounds();
}

/** From the order page through the drink or snack pop-up and the bill sheet to the buzzer step. */
async function toTags(shown: SyncedKiosk): Promise<void> {
  // Add to order puts the soup and its spice level on the draft.
  if (shown.has('bowl-sheet')) await shown.press('bowl-add');
  await shown.press('review');
  if (shown.has('upsell-no')) await shown.press('upsell-no');
  await shown.press('continue');
  expect(shown.has('scan-demo-buzzer')).toBe(true);
}

const toast = () => document.querySelector('[data-testid="toast"]')?.textContent ?? '';

async function scan(shown: SyncedKiosk, code: string): Promise<void> {
  shown.station.devices.scanner.scan(code);
  await shown.rounds();
}

describe('bill-and-receipt kiosk, a member QR checked with the cloud', () => {
  it('shows the member number the cloud answers, on the order page, with no demo mark and no character of the pass', async () => {
    const shown = await aKioskWhoseCloudKnowsPass();
    await onOrderStart(shown);
    await scan(shown, PASS);
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    expect(shown.has('member-chip')).toBe(true);
    expect(shown.texts()).toContain('Member 100014');
    expect(shown.texts()).not.toContain('Demo');
    expect(shown.texts().filter((text) => PASS_RUNS.some((run) => text.includes(run)))).toEqual([]);
  });

  it('says a pass nobody holds is not a member QR, and the diner stays on the order page', async () => {
    const shown = await aKioskWhoseCloudKnowsPass();
    await onOrderStart(shown);
    await scan(shown, 'zZ9yY8xX7wW6vV5uU4tT3sS2rR1qQ0pP');
    expect(shown.texts()).toContain(copy.en.notMember);
    expect(shown.testIDs('base-').length).toBeGreaterThan(0);
    expect(shown.has('member-chip')).toBe(false);
  });

  it("a member QR scanned on the order page with the cloud unreachable adds no member and says it can't check members now", async () => {
    const shown = await aKioskWhoseCloudKnowsPass();
    await onOrderStart(shown);
    shown.cloud.arm('offline');
    await scan(shown, PASS);
    expect(shown.has('member-chip')).toBe(false);
    expect(shown.texts()).toContain(copy.en.memberCheckDown);
  });

  it('a member the cloud answers only after the diner taps Start over and starts again is not added to the new order', async () => {
    const shown = await aKioskWhoseCloudKnowsPass();
    const release = holdAnswers(shown);
    await onOrderStart(shown);
    await scan(shown, PASS);
    await shown.press('start-over');
    await onOrderStart(shown);
    await release();
    expect(shown.has('member-chip')).toBe(false);
    expect(shown.texts()).not.toContain('Member 100014');
    expect(toast()).toBe('');
  });

  it('a member QR scanned on the order page and answered once the diner is on the buzzer step is added, and the toast says so there', async () => {
    const shown = await aKioskWhoseCloudKnowsPass();
    const release = holdAnswers(shown);
    await onOrderPage(shown);
    await scan(shown, PASS);
    await toTags(shown);
    expect(shown.has('member-chip')).toBe(false);
    await release();
    expect(shown.has('scan-demo-buzzer')).toBe(true);
    expect(toast()).toBe(copy.en.memberAdded);
    // The buzzer step has no header; the pay screen's names the member.
    await scan(shown, 'KM-BZ-DMBZ00000007');
    await scan(shown, 'KM-CL-DMCC00000012');
    await shown.press('pay');
    expect(shown.has('pay-amount')).toBe(true);
    expect(shown.texts()).toContain('Member 100014');
  });

  it('a member QR scanned on the buzzer step and answered once the pay screen shows is too late: no member is added', async () => {
    const shown = await aKioskWhoseCloudKnowsPass();
    const release = holdAnswers(shown);
    await onOrderPage(shown);
    await toTags(shown);
    await scan(shown, PASS);
    await scan(shown, 'KM-BZ-DMBZ00000007');
    await scan(shown, 'KM-CL-DMCC00000012');
    await shown.press('pay');
    expect(shown.has('pay-amount')).toBe(true);
    await release();
    expect(shown.has('member-chip')).toBe(false);
    expect(shown.texts()).not.toContain('Member 100014');
    expect(toast()).toBe('');
  });

  it('a member QR scanned on the buzzer step after Back from the pay screen is added: payment had not started', async () => {
    const shown = await aKioskWhoseCloudKnowsPass();
    await onOrderPage(shown);
    await toTags(shown);
    await scan(shown, 'KM-BZ-DMBZ00000007');
    await scan(shown, 'KM-CL-DMCC00000012');
    await shown.press('pay');
    expect(shown.has('pay-amount')).toBe(true);
    await shown.press('back');
    expect(shown.has('pay-amount')).toBe(false);
    await scan(shown, PASS);
    expect(toast()).toBe(copy.en.memberAdded);
    await shown.press('pay');
    expect(shown.texts()).toContain('Member 100014');
  });

  it("a live kiosk with no cloud link never takes a member: it says it can't check members now", async () => {
    kiosk = await renderKiosk(undefined, { screensTrading: { mode: 'live' } });
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    shown.station.devices.scanner.scan(PASS);
    await shown.settle();
    expect(shown.texts()).toContain(copy.en.memberCheckDown);
    expect(shown.has('member-chip')).toBe(false);
  });
});
