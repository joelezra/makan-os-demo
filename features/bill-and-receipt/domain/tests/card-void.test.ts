import { describe, expect, it } from 'vitest';
import type { StationContext } from '@makan/contracts';
import type { CardTerminalAdapter, VoidAnswer } from '../../../../seams/card-terminal/port/index.ts';
import { cardVoid as declared } from '../after-the-terminal.ts';

if (declared.delivery !== 'at most once') throw new Error('the card void is at most once');
const cardVoid = declared;

/**
 * The card void: the station effect that takes a `tender attempt void sent`
 * to the terminal once, where staff finish it (host menu, then OK). The X990
 * adapter waits 180 s for them (seams/card-terminal/device/x990-usb.ts), so
 * the effect must outlast that wait, and a void the terminal never answered
 * holds the terminal as a sale does: it may still sit on its Confirm screen.
 */
const attemptId = '0192a1b2-0000-7000-8000-00000000a7c1';
const voidSent = {
  eventId: '0192a1b2-0000-7000-8000-0000000e0009',
  kind: 'tender attempt void sent',
  payload: { attemptId, draftId: '0192a1b2-0000-7000-8000-00000000d0a1', why: 'partial approval', terminalInvoice: '000004', amount: 1250, echoTag: 'V1V2' },
} as never;
const at = { context: {} as StationContext, afterCrash: false, sent: () => undefined, rows: () => Promise.reject(new Error('the card void reads no projection')), give: () => undefined, take: () => Promise.resolve(null), siteOrigin: null };
const answering = (answer: VoidAnswer) => ({ void: () => Promise.resolve(answer) }) as unknown as CardTerminalAdapter;

describe('bill-and-receipt card void on the terminal', () => {
  it("outlasts the X990's 180 s wait for staff to finish a void", () => {
    expect(cardVoid.timeoutMs).toBeGreaterThan(180_000);
  });

  it('a void the terminal never answered holds the terminal, as a sale with no answer does; an answer holds nothing', async () => {
    expect(await cardVoid.run(voidSent, answering({ outcome: 'unresolved', why: 'no answer' }), at)).toMatchObject({ hold: true });
    expect((await cardVoid.run(voidSent, answering({ outcome: 'not finished' }), at)).hold).toBeUndefined();
  });

  it("recording the void unresolved never frees the terminal it holds; the void's known end does", () => {
    const recorded = (kind: string, answer?: string) => ({ kind, payload: { attemptId, answer } }) as never;
    expect(cardVoid.unlocks?.(voidSent, recorded('tender attempt void not confirmed', 'unresolved'))).toBe(false);
    expect(cardVoid.unlocks?.(voidSent, recorded('tender attempt void not confirmed', 'not finished'))).toBe(true);
    expect(cardVoid.unlocks?.(voidSent, recorded('tender attempt voided'))).toBe(true);
  });
});
