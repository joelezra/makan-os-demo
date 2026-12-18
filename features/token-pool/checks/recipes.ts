import { onClock, recipe } from '@makan/cli/kit';
import { demoShopSteps, outletManagerStep } from '../../organisation/checks/index.ts';

/** KM Test's outlet manager: an outlet's tokens are theirs to make too (staff-roles R6). */
const KM_MANAGER = '01a20000-0000-7000-8000-00000000a0b1';

const OPEN = '2026-11-17T09:00:00+08:00';
/** The demo shop: KM Test, captured as {outletId}, with its kiosks bound. */
const shop = demoShopSteps(OPEN);

/** Any token: a row's tokens are matched one by one, so `{}` stands for one not looked at. */
const ANY = {};

export const makeTokens = recipe('an owner makes clips and buzzers for an outlet: each takes the lowest free number and a fresh code, nothing passes 999; the outlet\'s own manager makes clips too', {
  journey: 'token-pool.make-tokens',
  intent: `KM Test gets 3 clips: clips 1 to 3, each with its own code. Clip 2 is deleted, then 2 more are made: they are clip 2 again, with a new code, and clip 4. 201 buzzers at once is refused "too many at once". 900 buzzers go in as five runs (200, 200, 200, 200, 100); 150 more would pass 999: refused "not enough numbers" with 99 still free. KM Test's outlet manager makes a clip at their own outlet: clip 5.`,
  steps: onClock(OPEN, [
    ...shop,
    { line: 'token-pool make-tokens --outlet-id {outletId} --kind clip --count 3', expect: 'accepted', events: ['tokens made'], capture: { c1: 'events.0.payload.tokens.0.code', c2: 'events.0.payload.tokens.1.code', c3: 'events.0.payload.tokens.2.code' } },
    { line: 'token-pool show token-pool', expect: 'rows', row: { outletId: '{outletId}', kind: 'clip', tokens: [{ number: 1, code: '{c1}' }, { number: 2, code: '{c2}' }, { number: 3, code: '{c3}' }] } },
    { line: 'token-pool delete-token --outlet-id {outletId} --kind clip --number 2', expect: 'accepted', events: ['token deleted'] },
    { line: 'token-pool make-tokens --outlet-id {outletId} --kind clip --count 2', expect: 'accepted', events: ['tokens made'], capture: { n2: 'events.0.payload.tokens.0.code', n4: 'events.0.payload.tokens.1.code' } },
    { line: 'token-pool show token-pool', expect: 'rows', row: { kind: 'clip', tokens: [{ number: 1, code: '{c1}' }, { number: 2, code: '{n2}' }, { number: 3, code: '{c3}' }, { number: 4, code: '{n4}' }] } },
    { line: 'token-pool show token-pool', expect: 'rows', noRow: { kind: 'clip', tokens: [ANY, { code: '{c2}' }, ANY, ANY] } },
    { line: 'token-pool make-tokens --outlet-id {outletId} --kind buzzer --count 201', expect: { refused: 'too many at once', detail: { most: 200 } } },
    ...[200, 200, 200, 200, 100].map((count) => ({ line: `token-pool make-tokens --outlet-id {outletId} --kind buzzer --count ${String(count)}`, expect: 'accepted' as const })),
    { line: 'token-pool make-tokens --outlet-id {outletId} --kind buzzer --count 150', expect: { refused: 'not enough numbers', detail: { free: 99 } } },
    outletManagerStep(KM_MANAGER),
    { line: `token-pool make-tokens --outlet-id {outletId} --kind clip --count 1 --as staff:${KM_MANAGER}`, expect: 'accepted', events: ['tokens made'], capture: { n5: 'events.0.payload.tokens.0.code' } },
    { line: 'token-pool show token-pool', expect: 'rows', row: { kind: 'clip', tokens: [ANY, ANY, ANY, ANY, { number: 5, code: '{n5}' }] } },
  ]),
});

export const deleteToken = recipe('an owner deletes a lost clip: it is gone and its number is free, and the clip made next under that number has a new code', {
  journey: 'token-pool.delete',
  intent: 'KM Test has clips 1 to 5. Clip 3 is lost: deleted at 10:00, by the owner. It is no longer listed, and deleting it again, or clip 6 that was never made, is refused "no such token". A new clip takes number 3 with a new code, so the lost clip\'s sticker matches no clip of the outlet.',
  steps: onClock(OPEN, [
    ...shop,
    { line: 'token-pool make-tokens --outlet-id {outletId} --kind clip --count 5', expect: 'accepted', capture: { old3: 'events.0.payload.tokens.2.code' } },
    { line: 'token-pool delete-token --outlet-id {outletId} --kind clip --number 3 --at 2026-11-17T10:00:00+08:00', expect: 'accepted', events: ['token deleted'] },
    { line: 'token-pool show token-pool', expect: 'rows', row: { kind: 'clip', tokens: [{ number: 1 }, { number: 2 }, { number: 4 }, { number: 5 }] } },
    { line: 'token-pool delete-token --outlet-id {outletId} --kind clip --number 3', expect: { refused: 'no such token' } },
    { line: 'token-pool delete-token --outlet-id {outletId} --kind clip --number 6', expect: { refused: 'no such token' } },
    { line: 'token-pool make-tokens --outlet-id {outletId} --kind clip --count 1', expect: 'accepted', events: ['tokens made'], capture: { new3: 'events.0.payload.tokens.0.code' } },
    { line: 'token-pool show token-pool', expect: 'rows', row: { kind: 'clip', tokens: [{ number: 1 }, { number: 2 }, { number: 3, code: '{new3}' }, { number: 4 }, { number: 5 }] } },
    { line: 'token-pool show token-pool', expect: 'rows', noRow: { kind: 'clip', tokens: [ANY, ANY, { code: '{old3}' }, ANY, ANY] } },
  ]),
});

export const printStickers = recipe("an owner prints buzzers 1 to 3 with buzzer 2 deleted: the print names buzzers 1 and 3 by the codes the pool holds and never buzzer 2; the outlet's own manager prints buzzer 3 again as a PNG", {
  journey: 'token-pool.print-stickers',
  intent: `KM Test makes 3 buzzers; buzzer 2 is lost and deleted. The owner prints buzzers 1 to 3 on an A4 sheet at 40 mm: the print keeps the run asked, 1-3, and names two stickers drawn, buzzer 1 and buzzer 3, each with the code the pool holds for it, in number order, so buzzer 2 is skipped and its old code is never printed. Printing buzzer 2 alone is refused "nothing to print". KM Test's outlet manager prints buzzer 3 again, a replacement sticker, as a PNG at 25 mm: the print names buzzer 3's code and the manager is its actor.`,
  steps: onClock(OPEN, [
    ...shop,
    { line: 'token-pool make-tokens --outlet-id {outletId} --kind buzzer --count 3', expect: 'accepted', events: ['tokens made'] },
    { line: 'token-pool delete-token --outlet-id {outletId} --kind buzzer --number 2', expect: 'accepted', events: ['token deleted'] },
    { line: 'token-pool print-stickers --outlet-id {outletId} --kind buzzer --numbers 1-3 --side-mm 40 --output sheet', expect: 'accepted', events: ['stickers printed'], capture: { p1: 'events.0.payload.tokens.0.code', p2: 'events.0.payload.tokens.1.code' } },
    { line: 'token-pool show token-pool', expect: 'rows', row: { outletId: '{outletId}', kind: 'buzzer', tokens: [{ number: 1, code: '{p1}' }, { number: 3, code: '{p2}' }] } },
    { line: 'token-pool show sticker-prints', expect: 'rows', row: { outletId: '{outletId}', kind: 'buzzer', asked: ['1-3'], sideMm: 40, output: 'sheet', tokens: [{ number: 1, code: '{p1}' }, { number: 3, code: '{p2}' }] } },
    { line: 'token-pool print-stickers --outlet-id {outletId} --kind buzzer --numbers 2 --side-mm 40 --output sheet', expect: { refused: 'nothing to print' } },
    outletManagerStep(KM_MANAGER),
    { line: `token-pool print-stickers --outlet-id {outletId} --kind buzzer --numbers 3 --side-mm 25 --output png --as staff:${KM_MANAGER}`, expect: 'accepted', events: ['stickers printed'], capture: { r3: 'events.0.payload.tokens.0.code' } },
    { line: 'token-pool show token-pool', expect: 'rows', row: { kind: 'buzzer', tokens: [ANY, { number: 3, code: '{r3}' }] } },
    { line: 'token-pool show sticker-prints', expect: 'rows', row: { kind: 'buzzer', asked: ['3'], sideMm: 25, output: 'png', by: KM_MANAGER, tokens: [{ number: 3, code: '{r3}' }] } },
  ]),
});
