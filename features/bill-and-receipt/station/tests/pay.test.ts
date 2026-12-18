// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { heldEvents } from '@makan/station/kit';
import { renderKiosk, renderSyncedKiosk, rowsOf, terminalByHand, type RenderedKiosk } from '@makan/station/testing';
import { HoldVoucher, IdentifyMember, KeepDraftHolds, MemberIdentified, VoucherHeld, memberVouchers } from '../../../crm/domain/index.ts';
import { PriceOrTariffChanged, menuItems } from '../../../menu-catalogue/domain/index.ts';
import { FailedPaymentLimitSet, MinimumWeightSet, draftPayments, tenderAttempts } from '../../domain/index.ts';
import { reviewOrder } from './fixtures.ts';
import { copy } from '../copy.ts';
import { DEMO_VOUCHERS } from '../member-vouchers.ts';

let kiosk: RenderedKiosk | undefined;
/** The kiosk's card terminal: each sale waits until the test lets it answer. */
let hand = terminalByHand();
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

/** A guest's order with buzzer 7 and clip 12 scanned, on the pay screen; the waits tick on the test's clock. */
type Terminal = ReturnType<typeof terminalByHand>['devices']['card terminal'];

async function onPayScreen(trading: 'test' | 'live' = 'test', wrap: (terminal: Terminal) => Terminal = (terminal) => terminal): Promise<{ readonly shown: RenderedKiosk; readonly billed: string; readonly tagged: string }> {
  // The station's clock (Date) and the screens' tickers run on the test's clock; the rest (the station's own waits) on the real one.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  hand = terminalByHand();
  kiosk = await renderKiosk(undefined, { devices: { ...hand.devices, 'card terminal': wrap(hand.devices['card terminal']) }, ...(trading === 'live' && { screensTrading: { mode: 'live' } }) });
  const shown = kiosk;
  return { shown, ...(await orderToPay(shown)) };
}

/** From Start: a dine-in guest's 486 g soup with its spice, buzzer 7 and clip 12 scanned, then Pay; the subtotal the review showed and the amount the buzzer step showed. */
async function orderToPay(shown: RenderedKiosk): Promise<{ readonly billed: string; readonly tagged: string }> {
  await shown.press('start');
  await shown.press('dining-dine-in');
  // A tap on a soup opens the bowl's sheet, which holds the spice levels.
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has no base');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has no spice');
  await shown.press(spice);
  shown.station.devices.scale.place(486);
  await shown.settle();
  await reviewOrder(shown);
  const billed = text('bill-subtotal');
  await shown.press('continue');
  await demo(shown, 'demo-KM-BZ-DMBZ00000007');
  await demo(shown, 'demo-KM-CL-DMCC00000012');
  const tagged = text('tags-amount');
  await shown.press('pay');
  return { billed, tagged };
}

/** Press a demo panel control, opening the panel first when the window is too narrow to show it beside the kiosk. */
async function demo(shown: RenderedKiosk, testID: string): Promise<void> {
  if (!shown.has(testID)) await shown.press('demo-toggle');
  await shown.press(testID);
}

/** The diner does what the terminal asks: the waiting sale reaches the (emulated) terminal, which answers as armed; the station records it. */
async function terminalAnswers(shown: RenderedKiosk): Promise<void> {
  expect(hand.answer()).toBe(true);
  await shown.station.effectsIdle();
  await shown.settle();
}

async function wait(shown: RenderedKiosk, seconds: number): Promise<void> {
  for (let second = 0; second < seconds; second += 1) {
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await shown.settle();
  }
}

describe('bill-and-receipt kiosk, paying (the card charge on the emulated terminal)', () => {
  it('offers neither Card nor QR once the card terminal fails two probes in a row (a USB write stuck), and both again when it answers (G65)', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    hand = terminalByHand();
    let stuck = false;
    const terminal = hand.devices['card terminal'];
    kiosk = await renderKiosk(undefined, { devices: { ...hand.devices, 'card terminal': { ...terminal, probe: () => Promise.resolve(stuck ? { reachable: false, why: 'write stuck' } : { reachable: true }) } } });
    const shown = kiosk;
    await orderToPay(shown);
    expect([shown.has('pay-card'), shown.has('pay-qr')]).toEqual([true, true]);
    stuck = true;
    await wait(shown, 1);
    expect([shown.has('pay-card'), shown.has('pay-qr')]).toEqual([true, true]);
    await wait(shown, 1);
    expect([shown.has('pay-card'), shown.has('pay-qr')]).toEqual([false, false]);
    expect(shown.texts()).toContain(copy.en.terminalOut);
    stuck = false;
    await wait(shown, 1);
    expect([shown.has('pay-card'), shown.has('pay-qr')]).toEqual([true, true]);
  });

  it('asks for the bill as its payment prices it, rounded once to 5 sen, with the buzzer, the clip and the two ways to pay', async () => {
    const { shown, billed } = await onPayScreen();
    // 486 g of the sample soup: RM 34.02 on the order, RM 34.00 to pay after the one rounding line.
    expect(billed).toMatch(/^RM34\.02$/);
    expect(text('pay-amount')).toMatch(/^RM34\.00$/);
    expect(text('pay-buzzer')).toBe('7');
    expect(text('pay-clip')).toBe('12');
    expect(shown.texts()).toContain(copy.en.yourBuzzer);
    expect(shown.texts()).toContain(copy.en.yourClip);
    expect(shown.texts()).toContain(copy.en.payTitle);
    expect(shown.texts()).toContain(copy.en.payQr);
    expect(shown.texts()).toContain(copy.en.payCard);
  });

  it('one amount everywhere: the buzzer step and Pay show the bill\'s rounded due, the terminal is asked for it and the issued bill collected it', async () => {
    const { shown, tagged } = await onPayScreen();
    await shown.press('pay-card');
    await terminalAnswers(shown);
    const [charged] = hand.terminal.observed().filter((sent) => sent.kind === 'charge');
    const [payment] = (await rowsOf(shown.station, draftPayments)).values();
    // 486 g of the sample soup: RM 34.02 on the order, RM 34.00 due after the one rounding line.
    expect(tagged).toMatch(/^RM34\.00$/);
    expect(charged?.amount).toBe(3400);
    expect(payment?.bill?.collected).toBe(3400);
  });

  it('card, nothing picked: waits on the terminal with no way to cancel, counting down its wait, then is paid and shows the buzzer to take', async () => {
    const { shown } = await onPayScreen();
    await shown.press('pay-card');
    expect(shown.texts()).toContain(copy.en.cardWait);
    expect(text('pay-amount')).toMatch(/^RM34\.00$/);
    expect(text('pay-buzzer')).toBe('7');
    expect(text('pay-clip')).toBe('12');
    expect(shown.has('pay-qr')).toBe(false);
    expect(shown.has('start-over')).toBe(false);
    expect(shown.has('back')).toBe(false);
    // The terminal's own card wait (60 s on the X990's Present Card screen), not the rail timeout: the two countdowns match.
    expect(text('qr-countdown')).toBe('1:00');
    await wait(shown, 1);
    expect(text('qr-countdown')).toBe('0:59');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.endTitle);
    expect(text('done-buzzer')).toBe('7');
    expect(shown.texts()).toContain(copy.en.takeBuzzer.replace('{n}', '7'));
  });

  it('card declined: says so in plain words, how many tries are left and when the order ends; Try again pays by card again', async () => {
    const { shown } = await onPayScreen();
    await demo(shown, 'demo-decline');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.cardDeclined);
    expect(shown.texts()).toContain(copy.en.cardDeclinedNote);
    expect(text('pay-declined-warning')).toBe('This order will end after 3 failed payments.');
    expect(text('pay-again')).toBe('Try again (2 of 3 left)');
    expect(shown.has('pay-other')).toBe(true);
    expect(shown.has('done-buzzer')).toBe(false);
    expect(shown.has('start-over')).toBe(true);
    await demo(shown, 'demo-approve');
    await shown.press('pay-again');
    expect(shown.texts()).toContain(copy.en.cardWait);
    await terminalAnswers(shown);
    expect(text('done-buzzer')).toBe('7');
  });

  it('Choose another way offers QR and card again, and a wallet pays', async () => {
    const { shown } = await onPayScreen();
    await demo(shown, 'demo-decline');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    await shown.press('pay-other');
    expect(shown.has('pay-declined')).toBe(false);
    expect(shown.texts()).toContain(copy.en.payTitle);
    await demo(shown, 'demo-wallet-approve');
    await shown.press('pay-qr');
    expect(shown.texts()).toContain(copy.en.qrTerminalWait);
    await terminalAnswers(shown);
    expect(text('done-buzzer')).toBe('7');
  });

  it('a QR the wallet declines says the payment, not a card, was not accepted, and Try again shows the QR again', async () => {
    const { shown } = await onPayScreen();
    await demo(shown, 'demo-decline');
    await shown.press('pay-qr');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.qrDeclined);
    expect(shown.texts()).not.toContain(copy.en.cardDeclined);
    await shown.press('pay-again');
    expect(shown.texts()).toContain(copy.en.qrTerminalWait);
  });

  it('the third failed payment ends the order: no bill, no buzzer to take, and the kiosk starts again after 30 s (T4)', async () => {
    const { shown } = await onPayScreen();
    await demo(shown, 'demo-decline');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(text('pay-again')).toBe('Try again (2 of 3 left)');
    await demo(shown, 'demo-card-not-presented');
    await shown.press('pay-again');
    await terminalAnswers(shown);
    expect(text('pay-again')).toBe('Try again (1 of 3 left)');
    await demo(shown, 'demo-decline');
    await shown.press('pay-again');
    await terminalAnswers(shown);
    expect(shown.has('pay-order-ended')).toBe(true);
    expect(shown.texts()).toContain(copy.en.orderEnded);
    expect(shown.texts()).toContain(copy.en.orderEndedNote.replace('{max}', '3'));
    expect(shown.has('pay-order-closed')).toBe(false);
    expect(shown.has('pay-again')).toBe(false);
    expect(shown.has('pay-card')).toBe(false);
    expect(shown.has('done-buzzer')).toBe(false);
    const [ended] = (await rowsOf(shown.station, draftPayments)).values();
    expect(ended).toMatchObject({ failedPayments: 3, bill: null });
    await wait(shown, 30);
    expect(shown.has('start')).toBe(true);
    // Thirty seconds of screen ticks, each rendered: slow on a loaded machine.
  }, 20_000);

  it('a decline after Choose another way shows the decline again, counting on: the order has 1 of 3 tries left', async () => {
    const { shown } = await onPayScreen();
    await demo(shown, 'demo-decline');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    await shown.press('pay-other');
    await shown.press('pay-qr');
    await terminalAnswers(shown);
    expect(shown.has('pay-declined')).toBe(true);
    expect(shown.texts()).toContain(copy.en.qrDeclined);
    expect(text('pay-again')).toBe('Try again (1 of 3 left)');
  });

  it("counts the tries from the outlet's failed payment limit: at 2, a decline leaves 1 of 2, and the second ends the order", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    hand = terminalByHand();
    kiosk = await renderKiosk(undefined, { devices: hand.devices }, [{ event: FailedPaymentLimitSet, payload: { limit: 2, was: 3 }, atStationOutlet: true }]);
    const shown = kiosk;
    await orderToPay(shown);
    await demo(shown, 'demo-decline');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(text('pay-again')).toBe('Try again (1 of 2 left)');
    expect(shown.texts()).toContain(copy.en.failedLimit.replace('{max}', '2'));
    await shown.press('pay-again');
    await terminalAnswers(shown);
    expect(shown.has('pay-order-ended')).toBe(true);
    expect(shown.texts()).toContain(copy.en.orderEndedNote.replace('{max}', '2'));
  });

  it('the third failed payment shows the order ended even when the payment rows arrive after the draft reads ended: never the order page', async () => {
    const { shown } = await onPayScreen();
    for (const answer of ['demo-decline', 'demo-decline'] as const) {
      await demo(shown, answer);
      await shown.press(shown.has('pay-again') ? 'pay-again' : 'pay-card');
      await terminalAnswers(shown);
    }
    // The payment rows answer 120 ms after the draft row, as a slow read would.
    const { executor } = shown.station;
    const rows = executor.rows.bind(executor);
    vi.spyOn(executor, 'rows').mockImplementation(async (projection, ...rest) => {
      const read = await rows(projection, ...rest);
      if (projection.name === 'draft-payments' || projection.name === 'tender-attempts') await new Promise((done) => setTimeout(done, 120));
      return read;
    });
    const onOrderPage: string[] = [];
    const watch = new MutationObserver(() => {
      if (shown.testIDs('base-').length > 0 || shown.has('review')) onOrderPage.push('order page');
    });
    watch.observe(document.body, { subtree: true, childList: true });
    await demo(shown, 'demo-decline');
    await shown.press('pay-again');
    await terminalAnswers(shown);
    await new Promise((done) => setTimeout(done, 400));
    await shown.settle();
    watch.disconnect();
    expect(onOrderPage).toEqual([]);
    expect(shown.has('pay-order-ended')).toBe(true);
  });

  it('Start again on an order its failed payments ended goes to Start for the next diner', async () => {
    const { shown } = await onPayScreen();
    for (const answer of ['demo-decline', 'demo-decline', 'demo-decline'] as const) {
      await demo(shown, answer);
      await shown.press(shown.has('pay-again') ? 'pay-again' : 'pay-card');
      await terminalAnswers(shown);
    }
    await shown.press('start-again');
    expect(shown.has('start')).toBe(true);
  });

  it('the terminal answer the demo panel picked stays lit for the next order, as the terminal keeps answering with it', async () => {
    const { shown } = await onPayScreen();
    if (!shown.has('demo-approve')) await shown.press('demo-toggle');
    // How the panel draws its lit answer and an unlit one, read before any pick: Approve is lit then.
    const look = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.getAttribute('class');
    const lit = look('demo-approve');
    const unlit = look('demo-decline');
    expect(lit).not.toBe(unlit);
    await demo(shown, 'demo-decline');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    await shown.press('start-over');
    if (!shown.has('demo-approve')) await shown.press('demo-toggle');
    expect(look('demo-decline')).toBe(lit);
    expect(look('demo-approve')).toBe(unlit);
    await orderToPay(shown);
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.cardDeclined);
  });

  it('on a narrow screen, the terminal answer picked stays lit after the demo panel is folded and opened again', async () => {
    const { shown } = await onPayScreen();
    expect(shown.has('demo-toggle')).toBe(true);
    if (!shown.has('demo-approve')) await shown.press('demo-toggle');
    const look = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.getAttribute('class');
    const lit = look('demo-approve');
    const unlit = look('demo-decline');
    await shown.press('demo-decline');
    await shown.press('demo-toggle');
    expect(shown.has('demo-decline')).toBe(false);
    await shown.press('demo-toggle');
    expect(look('demo-decline')).toBe(lit);
    expect(look('demo-approve')).toBe(unlit);
  });

  it('no card presented in time: says no card was read and nothing was charged, never the parked or checking screen, and the diner can try again or choose another way', async () => {
    const { shown } = await onPayScreen();
    await demo(shown, 'demo-card-not-presented');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.noCardRead);
    expect(shown.texts()).toContain(copy.en.nothingCharged);
    expect(shown.texts()).not.toContain(copy.en.parked);
    expect(shown.texts()).not.toContain(copy.en.parkedUnknown);
    expect(text('pay-again')).toBe('Try again (2 of 3 left)');
    await shown.press('pay-other');
    expect(shown.texts()).toContain(copy.en.payTitle);
    expect(shown.has('pay-card')).toBe(true);
  });

  it('card, the terminal silent past its own card wait: the countdown stops at 0:00 as the terminal\'s does, then says the terminal is working on it, never a countdown past it', async () => {
    const { shown } = await onPayScreen();
    await shown.press('pay-card');
    await wait(shown, 60);
    expect(text('qr-countdown')).toBe('0:00');
    expect(shown.texts()).toContain(copy.en.cardWait);
    // The terminal answers CT about 2 s after its countdown ends; silent past that, it has a card or a wallet and is with the bank or asking for a PIN.
    await wait(shown, 5);
    expect(shown.texts()).toContain(copy.en.terminalWorking);
    expect(shown.texts()).toContain(copy.en.terminalWorkingNote);
    expect(shown.has('qr-countdown')).toBe(false);
    expect(shown.has('start-over')).toBe(false);
    await terminalAnswers(shown);
    expect(text('done-buzzer')).toBe('7');
  }, 20_000);

  it('station-order.idle-ends step 4: never asks to continue or starts over on idle while the terminal is on the sale: the pay screen stays past the idle time until the terminal answers', async () => {
    const { shown } = await onPayScreen();
    await shown.press('pay-card');
    await wait(shown, 130);
    expect(shown.has('start')).toBe(false);
    expect(shown.has('idle-prompt')).toBe(false);
    expect(shown.texts()).toContain(copy.en.terminalWorking);
    await terminalAnswers(shown);
    expect(text('done-buzzer')).toBe('7');
  }, 30_000);

  it('the bank did not answer the terminal (BT, a card read): says the payment is being checked with the bank', async () => {
    const { shown } = await onPayScreen();
    hand.terminal.arm('terminal-offline');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.parkedBank);
    expect(shown.texts()).not.toContain(copy.en.parked);
    expect(shown.texts()).not.toContain(copy.en.noCardRead);
  });

  it('a card the terminal refused before it gave up (CT naming the card): says the card was refused and nothing was charged, not that no card was read', async () => {
    const { shown } = await onPayScreen('test', (terminal) => ({ ...terminal, charge: async (request) => {
      await terminal.charge(request);
      return { outcome: 'declined', decline: { kind: 'nothing presented', presented: { kind: 'card', name: 'VISA' } } };
    } }));
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.cardRefused);
    expect(shown.texts()).toContain(copy.en.nothingCharged);
    expect(shown.texts()).not.toContain(copy.en.noCardRead);
    expect(shown.has('pay-again')).toBe(true);
  });

  it('QR, the terminal silent past its wait: says it is working on the payment, with no word of a PIN', async () => {
    const { shown } = await onPayScreen();
    await shown.press('pay-qr');
    await wait(shown, 66);
    expect(shown.texts()).toContain(copy.en.terminalWorking);
    expect(shown.texts()).toContain(copy.en.terminalWorkingNoteQr);
    expect(shown.texts()).not.toContain(copy.en.terminalWorkingNote);
    await terminalAnswers(shown);
  }, 20_000);

  it('counts the card wait from when the sale reaches the terminal, not from when the line was opened for it', async () => {
    let reach: () => void = () => undefined;
    const reached = new Promise<void>((done) => {
      reach = done;
    });
    // Opening the USB line takes 5 s; the frame reaches the terminal after it.
    const { shown } = await onPayScreen('test', (terminal) => ({ ...terminal, charge: async (request) => {
      await reached;
      return terminal.charge(request);
    } }));
    await shown.press('pay-card');
    await wait(shown, 5);
    // The line still opening: no countdown yet, the card machine is being got ready.
    expect(shown.texts()).toContain(copy.en.terminalReady);
    expect(shown.has('qr-countdown')).toBe(false);
    reach();
    await shown.settle();
    expect(text('qr-countdown')).toBe('1:00');
    await wait(shown, 1);
    expect(text('qr-countdown')).toBe('0:59');
    await terminalAnswers(shown);
    expect(text('done-buzzer')).toBe('7');
  }, 20_000);

  it('an answer the kiosk refused to record leaves the attempt in flight with no call behind it: nothing holds the idle time, and the kiosk still starts over', async () => {
    // A terminal that approves another amount than the frame asked: its answer is refused, the manager alerted.
    const { shown } = await onPayScreen('test', (terminal) => ({ ...terminal, charge: async (request) => {
      const answer = await terminal.charge(request);
      return answer.outcome === 'approved' ? { ...answer, approval: { ...answer.approval, requested: (answer.approval.requested + 100) as typeof answer.approval.requested } } : answer;
    } }));
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.has('start')).toBe(false);
    await wait(shown, 125);
    expect(shown.has('start')).toBe(true);
  }, 30_000);

  it('QR, nothing picked: tells the diner to show the QR on the terminal, then is paid', async () => {
    const { shown } = await onPayScreen();
    await shown.press('pay-qr');
    expect(shown.texts()).toContain(copy.en.qrTerminalWait);
    expect(text('pay-amount')).toMatch(/^RM34\.00$/);
    expect(shown.has('start-over')).toBe(false);
    await wait(shown, 4);
    expect(shown.has('done-buzzer')).toBe(false);
    await terminalAnswers(shown);
    expect(text('done-buzzer')).toBe('7');
  });

  it('QR not scanned in time: says nothing was charged, and both ways are offered again', async () => {
    const { shown } = await onPayScreen();
    await demo(shown, 'demo-card-not-presented');
    await shown.press('pay-qr');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.nothingPresented);
    await shown.press('pay-other');
    expect(shown.has('pay-qr')).toBe(true);
    expect(shown.has('pay-card')).toBe(true);
  });

  it('Back goes to the buzzer and clip step, with both still set', async () => {
    const { shown } = await onPayScreen();
    await shown.press('back');
    expect(text('buzzer-number')).toBe('7');
    expect(text('clip-1-number')).toBe('12');
  });

  it('after paying, goes back to Start by itself after 10 s, with nothing of the order kept', async () => {
    const { shown } = await onPayScreen();
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.endTitle);
    await wait(shown, 9);
    expect(text('done-buzzer')).toBe('7');
    await wait(shown, 1);
    expect(shown.has('start')).toBe(true);
    await shown.press('start');
    await shown.press('dining-dine-in');
    expect(shown.has('member-chip')).toBe(false);
  });

  it('after paying, a tap anywhere on the paid screen starts a new order, but not in its first second', async () => {
    const { shown } = await onPayScreen();
    // The paid screen's first second is held on the test's clock: a tap then is the one that paid, carried over.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.endTitle);
    // After paying, Start over would read as cancelling the order: the paid screen has none.
    expect(shown.has('start-over')).toBe(false);
    expect(shown.has('new-order')).toBe(true);
    await shown.press('done-tap');
    expect(text('done-buzzer')).toBe('7');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await shown.press('done-tap');
    expect(shown.has('start')).toBe(true);
    expect(shown.has('done-buzzer')).toBe(false);
  });

  it('Start a new order after paying goes back to Start with nothing of the last order kept', async () => {
    const { shown } = await onPayScreen();
    await shown.press('pay-card');
    await terminalAnswers(shown);
    await shown.press('new-order');
    expect(shown.has('start')).toBe(true);
    await shown.press('start');
    await shown.press('dining-dine-in');
    // A tap on a soup opens the bowl's sheet, which holds the spice levels.
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    await reviewOrder(shown);
    await shown.press('continue');
    expect(shown.texts()).toContain(copy.en.buzzerHead);
  });
});

describe('bill-and-receipt kiosk, an RM0.00 bill', () => {
  it('offers no card or QR: Confirm order issues the bill with the buzzer and clip, and shows the buzzer to take', async () => {
    const voucher = DEMO_VOUCHERS.find((each) => each.benefit.kind === 'free grams');
    if (voucher === undefined) throw new Error('the demo member holds a free soup voucher');
    hand = terminalByHand();
    // The outlet's minimum bowl at 150 g: a 150 g soup is under the voucher's 200 g free.
    kiosk = await renderKiosk(undefined, { devices: hand.devices }, [{ event: MinimumWeightSet, payload: { grams: 150, was: 200 }, atStationOutlet: true }]);
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    shown.station.devices.scanner.scan('Qx7Zp2Vw9Kr4Tb8Ny3Lm6Hd1Fg5Js0AcUe');
    await shown.settle();
    await shown.press(`voucher-${voucher.voucherId}`);
    await shown.press('voucher-yes');
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    shown.station.devices.scale.place(150);
    await shown.settle();
    await reviewOrder(shown);
    await shown.press('continue');
    await demo(shown, 'demo-KM-BZ-DMBZ00000007');
    await demo(shown, 'demo-KM-CL-DMCC00000012');
    await shown.press('pay');
    expect(text('pay-amount')).toMatch(/^RM0\.00$/);
    expect(shown.has('pay-card')).toBe(false);
    expect(shown.has('pay-qr')).toBe(false);
    await shown.press('confirm-order');
    expect(shown.texts()).toContain(copy.en.endTitle);
    expect(text('done-buzzer')).toBe('7');
    const [payment] = (await rowsOf(shown.station, draftPayments)).values();
    expect(payment?.bill?.collected).toBe(0);
    expect(hand.terminal.observed()).toEqual([]);
  });
});

describe('bill-and-receipt kiosk, paying on a live outlet', () => {
  it('with no tax setting it takes no payment: says to ask the staff, shows no amount to pay, with Back, and never says paid', async () => {
    const { shown, tagged } = await onPayScreen('live');
    expect(shown.texts()).toContain(copy.en.payOff);
    // The bill cannot be priced, so no screen names an amount the terminal would never be asked for.
    expect(shown.has('pay-amount')).toBe(false);
    expect(tagged).toBe('');
    expect(shown.has('pay-card')).toBe(false);
    expect(shown.has('pay-qr')).toBe(false);
    await wait(shown, 10);
    expect(shown.texts()).not.toContain(copy.en.endTitle);
    expect(shown.has('done-buzzer')).toBe(false);
    await shown.press('back');
    expect(shown.texts()).toContain(copy.en.buzzerDone);
  });
  /** The diner's card parked on a silent terminal, then the rail answers the kiosk's own ask again (`resolve attempt`, as its tender runtime). */
  async function parkedThenAnswered(answer: (due: number) => object): Promise<RenderedKiosk> {
    const { shown } = await onPayScreen();
    hand.terminal.arm('timeout');
    await shown.press('pay-card');
    await wait(shown, 90);
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.parkedUnknown);
    const [attempt] = (await rowsOf(shown.station, tenderAttempts)).values();
    const runtime = { kind: 'system', process: 'tender runtime' } as const;
    expect(await shown.station.executor.execute('resolve attempt', { attemptId: attempt?.attemptId, answer: answer(attempt?.bill.due ?? 0) }, runtime)).toMatchObject({ outcome: 'accepted' });
    await shown.settle();
    return shown;
  }
  const notTheOrderPage = (shown: RenderedKiosk) => {
    expect(shown.testIDs('base-')).toEqual([]);
    expect(shown.has('review')).toBe(false);
  };

  it('a CT heard late while parked (no card, the terminal gave up after the kiosk stopped waiting): back to the pay screen, no card was read, and Try again with the tries left uncounted', async () => {
    const shown = await parkedThenAnswered(() => ({ outcome: 'declined', decline: { kind: 'nothing presented', presented: null } }));
    expect(shown.texts()).toContain(copy.en.noCardRead);
    expect(shown.texts()).not.toContain(copy.en.parkedUnknown);
    expect(shown.has('pay-order-closed')).toBe(false);
    expect(text('pay-again')).toBe('Try again (3 of 3 left)');
    hand.terminal.arm('approve');
    await shown.press('pay-again');
    await terminalAnswers(shown);
    expect(text('done-buzzer')).toBe('7');
  }, 20_000);

  it('a decline heard while parked ends the order with no count and no word on charges: it was no failed payment (T8)', async () => {
    const shown = await parkedThenAnswered(() => ({ outcome: 'declined', decline: { kind: 'host', code: '05' } }));
    expect(shown.has('pay-order-closed')).toBe(true);
    expect(shown.texts()).toContain(copy.en.orderClosed);
    expect(shown.has('pay-order-ended')).toBe(false);
    expect(shown.texts().join(' ')).not.toContain('Nothing was charged');
    notTheOrderPage(shown);
    await wait(shown, 30);
    expect(shown.has('start')).toBe(true);
  }, 20_000);

  it('an approval for the wrong amount heard while parked keeps the diner waiting for the manager while its void is owed: never ended, never the order page (T10)', async () => {
    const shown = await parkedThenAnswered((due) => ({
      outcome: 'approved',
      approval: { terminalId: null, merchantId: null, batch: null, terminalInvoice: '000004', trace: '000006', approvalCode: '770926', payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER', last4: '7973' }, requested: due, gross: due - 15, net: 0, responseCode: '00', frameHash: 'a'.repeat(64) },
    }));
    expect(shown.texts()).toContain(copy.en.endedVoidWait);
    expect(shown.texts()).not.toContain(copy.en.voidNotDone);
    expect(shown.has('pay-order-ended')).toBe(false);
    expect(shown.has('pay-order-closed')).toBe(false);
    expect(shown.texts().join(' ')).not.toContain('Nothing was charged');
    notTheOrderPage(shown);
  }, 20_000);

  it('a terminal that never answers parks the sale and says honestly it has no answer; the parked screen stays while the terminal may still be on the sale (about 3 min 10 s from it), then the next order takes a card', async () => {
    const { shown } = await onPayScreen();
    // The first diner's card: the terminal gives up at its rail timeout (90 s) and hears nothing on the one resolve.
    hand.terminal.arm('timeout');
    await shown.press('pay-card');
    await wait(shown, 90);
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.parkedUnknown);
    expect(shown.texts()).not.toContain(copy.en.parked);
    // The terminal may still be on the sale (held 3 min from it): the parked screen stays, past the 30 s it shows and past the idle time.
    await wait(shown, 60);
    expect(shown.has('start')).toBe(false);
    expect(shown.texts()).toContain(copy.en.parkedUnknown);
    // The hold over (90 s past the call's own 100 s bound), the kiosk starts over for the next diner; ordering stays open.
    await wait(shown, 45);
    expect(shown.has('start')).toBe(true);
    await orderToPay(shown);
    expect(hand.waiting()).toBe(0);
    // 3 min from the first sale: the terminal is free, and the card pays.
    expect(shown.texts()).not.toContain(copy.en.terminalBusy);
    hand.terminal.arm('approve');
    await shown.press('pay-card');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.endTitle);
    expect(hand.terminal.observed().filter((sent) => sent.kind === 'charge')).toHaveLength(2);
    // About 3 minutes of the kiosk's time, a second at a time: slower than the default 5 s.
  }, 20_000);
});

describe('bill-and-receipt kiosk, paying while the terminal voids (G56)', () => {
  it('an approval for the wrong amount is voided at the terminal: Pay offers no new sale until staff finish the void, then card works', async () => {
    const { shown } = await onPayScreen();
    // The terminal approves another amount: the station refuses it and voids it, and the X990 waits on its host menu for staff.
    hand.terminal.arm('amount-differs');
    hand.terminal.voidsWaitForStaff();
    await shown.press('pay-card');
    expect(hand.answer()).toBe(true);
    await wait(shown, 1);
    expect(shown.texts()).toContain(copy.en.terminalBusy);
    expect(shown.has('pay-card')).toBe(false);
    expect(shown.has('pay-qr')).toBe(false);
    // Staff finish the void on the terminal: the diner can pay again, and the next sale reaches it.
    hand.terminal.confirmVoid();
    await shown.station.effectsIdle();
    await wait(shown, 1);
    expect(shown.texts()).not.toContain(copy.en.terminalBusy);
    // A wrong approval is no failed payment of the diner's: all 3 tries are left.
    expect(text('pay-again')).toBe('Try again (3 of 3 left)');
    hand.terminal.arm('approve');
    await shown.press('pay-again');
    await terminalAnswers(shown);
    expect(shown.texts()).toContain(copy.en.endTitle);
    expect(hand.terminal.observed().filter((sent) => sent.kind === 'void')).toHaveLength(1);
  });

  it('an approval for the wrong amount whose void is not done: Pay takes no second payment and asks the diner to wait for the manager', async () => {
    const { shown } = await onPayScreen();
    // The terminal approves another amount and nobody finishes its void there: the approval may still stand.
    hand.terminal.arm('amount-differs');
    await shown.press('pay-card');
    expect(hand.answer()).toBe(true);
    await shown.station.effectsIdle();
    await wait(shown, 1);
    expect(shown.texts()).toContain(copy.en.voidNotDone);
    expect(shown.has('pay-card')).toBe(false);
    expect(shown.has('pay-qr')).toBe(false);
    expect(hand.terminal.observed().filter((sent) => sent.kind === 'charge')).toHaveLength(1);
  });
});

describe('bill-and-receipt kiosk, paying while the bill changes under it', () => {
  /**
   * No command changes a draft's bill while an attempt holds it (the draft
   * deciders refuse 'payment started'; 'set menu item' never moves an item to
   * another section). So the bill is changed here by a synced menu event the
   * cloud would never send: Potato Chips moved to the drinks, which takes the
   * draft's food under the voucher's RM 30.00 food minimum. Only the screen's
   * reading of the amount is under test.
   */
  it('waiting on the terminal, shows the amount the terminal was asked for, not the bill priced again since', async () => {
    const voucher = DEMO_VOUCHERS.find((each) => each.minSpendSen === 3000 && each.foodOnly);
    if (voucher === undefined) throw new Error('the demo member holds RM10 off RM30.00 of food');
    hand = terminalByHand();
    const shown = await renderSyncedKiosk(undefined, hand.devices);
    kiosk = shown;
    const { station } = shown;
    // CRM knows the member, lists them this one voucher, and holds it for the draft.
    const { voucherId, offer, name, benefit, minSpendSen, foodOnly } = voucher;
    const terms = { offer, name, benefit, faceSen: null, minSpendSen, minSpendGrams: null, foodOnly, orderTypes: ['dine in'] };
    shown.cloud.answerCommands((request) => {
      const { outletId, businessDay } = station.context();
      if (businessDay === null) throw new Error('the kiosk has no open business day');
      const body = request.body as Record<string, string>;
      const memberId = '0192a1b2-0000-7000-8000-00000000a001';
      const stationId = station.binding.stationId;
      if (request.kind === KeepDraftHolds.kind) return { outcome: 'accepted', events: [] };
      if (request.kind === HoldVoucher.kind) {
        const payload = { voucherId, memberId, draftId: body['draftId'], stationId, identificationId: body['identificationId'], orderType: body['orderType'], terms, holdSeconds: 330 };
        return { outcome: 'accepted', events: heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 12, [{ event: VoucherHeld, payload, outlet: { outletId, businessDay } }]) };
      }
      if (request.kind !== IdentifyMember.kind) return { outcome: 'refused', refusal: 'not this command' };
      const payload = { identificationId: request.commandId, memberId, memberNumber: 100014, stationId, draftId: body['draftId'] ?? null };
      return { outcome: 'accepted', events: heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 11, [{ event: MemberIdentified, payload, outlet: { outletId, businessDay } }]) };
    });
    shown.cloud.answerShows((request) =>
      request.projection === memberVouchers.name
        ? { outcome: 'rows', rows: [{ memberId: '0192a1b2-0000-7000-8000-00000000a001', stationId: station.binding.stationId, identificationId: request.query['identificationId'], draftId: null, vouchers: [{ voucherId, offer, name, terms: { benefit, window: null, minSpendSen, foodOnly, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in'] }, validFrom: null, expiresAt: null, hold: null }] }] }
        : { outcome: 'failed', cause: 'not this projection' },
    );
    const chips = [...(await rowsOf(station, menuItems)).values()].find((item) => item.name === 'Potato Chips');
    const chipsPrice = chips?.price;
    if (chips === undefined || chipsPrice?.section !== 'add-on') throw new Error('the sample menu has Potato Chips as an add-on');
    await shown.press('start');
    await shown.press('dining-dine-in');
    station.devices.scanner.scan('aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v4318');
    await shown.rounds();
    await shown.press(`voucher-${voucher.voucherId}`);
    await shown.press('voucher-yes');
    // A 300 g soup (RM 21.00) and two Potato Chips (RM 12.00): RM 33.00 of food, RM 10.00 off.
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    const [spice] = shown.testIDs('spice-');
    if (spice === undefined) throw new Error('the sample menu has no spice');
    await shown.press(spice);
    station.devices.scale.place(300);
    await shown.rounds();
    await shown.press('bowl-add');
    if (shown.has('drink-offer')) await shown.press('offer-no');
    await shown.press('rail-snacks');
    for (let tap = 0; tap < 2; tap += 1) {
      const plus = document.querySelector<HTMLElement>(`[data-testid="count-${chips.itemId}"] [aria-label="${copy.en.inc.replace('{name}', chips.name)}"]`);
      if (plus === null) throw new Error('no + on the Potato Chips tile');
      await act(() => {
        plus.click();
        return Promise.resolve();
      });
      await shown.rounds();
    }
    await shown.press('review');
    await shown.press('continue');
    station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    station.devices.scanner.scan('KM-CL-DMCC00000012');
    await shown.rounds();
    await shown.press('pay');
    expect(text('pay-amount')).toMatch(/^RM23\.00$/);
    await shown.press('pay-card');
    expect(shown.texts()).toContain(copy.en.cardWait);
    shown.publish(heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 9, [{ event: PriceOrTariffChanged, payload: { itemId: chips.itemId, price: { section: 'drink', unitPrice: chipsPrice.unitPrice }, was: chipsPrice } }], shown.head() + 1));
    await shown.rounds();
    expect((await rowsOf(station, menuItems)).get(chips.itemId)?.price?.section).toBe('drink');
    expect(shown.texts()).toContain(copy.en.cardWait);
    expect(text('pay-amount')).toMatch(/^RM23\.00$/);
    await terminalAnswers(shown);
    expect(hand.terminal.observed().filter((sent) => sent.kind === 'charge').map((sent) => sent.amount)).toEqual([2300]);
    expect(text('done-buzzer')).toBe('7');
  });
});
