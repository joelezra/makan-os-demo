import { onClock, recipe } from '@makan/cli/kit';
import { cliName } from '@makan/contracts';
import { OutletSet, SetOutlet, feature as organisation } from '../../organisation/domain/index.ts';
import { demoShopSteps } from '../../organisation/checks/index.ts';
import { secretHashOf } from '../domain/index.ts';

const OPEN = '2026-12-14T09:00:00+08:00';
const shop = demoShopSteps(OPEN);

const LINK = '01b30000-0000-7000-8000-00000000c001';
const TOKEN = 'kmtest-crew-link-token-0001-abcdefghijklmnop';
const SIGN_UP_PIN = '482913';
const SECOND_LINK = '01b30000-0000-7000-8000-00000000c002';
const SECOND_TOKEN = 'kmtest-crew-link-token-0002-abcdefghijklmnop';
const PASS = 'kmtest-crew-pass-0001-abcdefghijklmnopqrstuv';
const LOCKED_LINK = '01b30000-0000-7000-8000-00000000c004';
const LOCKED_TOKEN = 'kmtest-crew-link-token-0004-abcdefghijklmnop';

/** The command center's step: a link with its token's hash and its PIN, as the page sends them; the cloud keys the PIN. */
export const addLinkStep = (linkId: string, token: string, pin: string, at = OPEN) => ({
  line: `crew add-crew-sign-up-link --link-id ${linkId} --outlet-id {outletId} --token-hash ${secretHashOf('sign-up link', '', token)} --pin ${pin} --days 7 --at ${at}`,
  expect: 'accepted' as const,
  events: ['crew sign-up link added'],
});

/** Aina registers through KM Test's link and a manager approves her: her id is captured as {crewMemberId}. */
export const ainaSteps = [
  addLinkStep(LINK, TOKEN, SIGN_UP_PIN),
  { line: `crew register-crew-member --token ${TOKEN} --sign-up-pin ${SIGN_UP_PIN} --phone +60123450201 --name "Aina" --pin 135790 --as customer`, expect: 'accepted' as const, events: ['crew member registered'], capture: { crewMemberId: 'events.0.payload.crewMemberId' } },
  { line: 'crew admit-crew-member --crew-member-id {crewMemberId} --outlet-id {outletId}', expect: 'accepted' as const, events: ['crew member admitted'] },
] as const;

export const crewSignUp = recipe('someone registers as crew through a sign-up link and its PIN, waits on a manager, and signs in once approved; a wrong PIN counts, a declined phone may register again', {
  journey: 'crew.sign-up',
  intent: `The owner adds a sign-up link for KM Test, open 7 days. Aina opens it: a wrong sign-up PIN is counted (attempt 1); with the right one she registers with her phone, her name and a PIN of her own, and waits on a manager: signing in now signs nobody in, and answers exactly as a phone nobody registered does. Registering her phone again is refused "phone taken". The owner approves her: a wrong PIN at sign-in signs nobody in and names nobody, the right one signs her in, and she reads her own crew row. Ben registers through a second link and is declined: his phone may register again. Five wrong PINs at a third link lock it: the right PIN is then refused "pin locked". A closed link refuses "sign-up link ended".`,
  steps: onClock(OPEN, [
    ...shop,
    addLinkStep(LINK, TOKEN, SIGN_UP_PIN),
    { line: `crew register-crew-member --token ${TOKEN} --sign-up-pin 000000 --phone +60123450201 --name "Aina" --pin 135790 --as customer`, expect: 'accepted', events: ['crew sign-up pin rejected'] },
    { line: 'crew show crew-sign-up-links', expect: 'rows', row: { linkId: LINK, outletId: '{outletId}', ended: false, wrongPins: 1, locked: false } },
    { line: `crew register-crew-member --token ${TOKEN} --sign-up-pin ${SIGN_UP_PIN} --phone +60123450201 --name "Aina" --pin 135790 --as customer`, expect: 'accepted', events: ['crew member registered'], capture: { crewMemberId: 'events.0.payload.crewMemberId' } },
    { line: 'crew show crew-members', expect: 'rows', row: { crewMemberId: '{crewMemberId}', outletId: '{outletId}', status: 'pending' } },
    { line: `crew sign-in-crew-member --phone +60123450201 --pin 135790 --pass ${PASS} --as customer`, expect: 'accepted', events: [] },
    { line: `crew sign-in-crew-member --phone +60123459999 --pin 135790 --pass ${PASS} --as customer`, expect: 'accepted', events: [] },
    { line: `crew register-crew-member --token ${TOKEN} --sign-up-pin ${SIGN_UP_PIN} --phone +60123450201 --name "Aina" --pin 135790 --as customer`, expect: { refused: 'phone taken' } },
    { line: 'crew admit-crew-member --crew-member-id {crewMemberId} --outlet-id {outletId}', expect: 'accepted', events: ['crew member admitted'] },
    { line: 'crew show crew-members', expect: 'rows', row: { crewMemberId: '{crewMemberId}', status: 'admitted' } },
    { line: `crew sign-in-crew-member --phone +60123450201 --pin 999999 --pass ${PASS} --as customer`, expect: 'accepted', events: [] },
    { line: `crew sign-in-crew-member --phone +60123450201 --pin 135790 --pass ${PASS} --as customer`, expect: 'accepted', events: ['crew member signed in'] },
    { line: 'crew show crew-members --as crew:{crewMemberId}', expect: 'rows', row: { crewMemberId: '{crewMemberId}', status: 'admitted' } },
    addLinkStep(SECOND_LINK, SECOND_TOKEN, '246801'),
    { line: `crew register-crew-member --token ${SECOND_TOKEN} --sign-up-pin 246801 --phone +60123450202 --name "Ben" --pin 112233 --as customer`, expect: 'accepted', events: ['crew member registered'], capture: { ben: 'events.0.payload.crewMemberId' } },
    { line: 'crew decline-crew-member --crew-member-id {ben} --outlet-id {outletId}', expect: 'accepted', events: ['crew member declined'] },
    { line: 'crew show crew-members', expect: 'rows', row: { crewMemberId: '{ben}', status: 'declined' } },
    { line: `crew register-crew-member --token ${SECOND_TOKEN} --sign-up-pin 246801 --phone +60123450202 --name "Ben" --pin 112233 --as customer`, expect: 'accepted', events: ['crew member registered'] },
    addLinkStep(LOCKED_LINK, LOCKED_TOKEN, '864200'),
    ...[1, 2, 3, 4, 5].map(() => ({ line: `crew register-crew-member --token ${LOCKED_TOKEN} --sign-up-pin 000000 --phone +60123450204 --name "Dev" --pin 778899 --as customer`, expect: 'accepted' as const, events: ['crew sign-up pin rejected'] })),
    { line: `crew register-crew-member --token ${LOCKED_TOKEN} --sign-up-pin 864200 --phone +60123450204 --name "Dev" --pin 778899 --as customer`, expect: { refused: 'pin locked' } },
    { line: 'crew show crew-sign-up-links', expect: 'rows', row: { linkId: LOCKED_LINK, wrongPins: 5, locked: true } },
    { line: `crew end-crew-sign-up-link --link-id ${SECOND_LINK} --outlet-id {outletId}`, expect: 'accepted', events: ['crew sign-up link ended'] },
    { line: `crew register-crew-member --token ${SECOND_TOKEN} --sign-up-pin 246801 --phone +60123450203 --name "Chong" --pin 445566 --as customer`, expect: { refused: 'sign-up link ended' } },
  ]),
});

export const crewUnlock = recipe('five wrong PINs in a row lock a crew member out until a manager unlocks them; their own PIN then signs them in', {
  intent: 'Aina is approved at KM Test. Five wrong PINs in a row are each counted, with no event that names her; the sixth try, even with her right PIN, is refused "pin locked". The owner unlocks her: her own PIN signs her in, and unlocking her again is refused "crew member not locked".',
  steps: onClock(OPEN, [
    ...shop,
    ...ainaSteps,
    ...[1, 2, 3, 4, 5].map(() => ({ line: `crew sign-in-crew-member --phone +60123450201 --pin 999999 --pass ${PASS} --as customer`, expect: 'accepted' as const, events: [] })),
    { line: `crew sign-in-crew-member --phone +60123450201 --pin 135790 --pass ${PASS} --as customer`, expect: { refused: 'pin locked' } },
    { line: 'crew unlock-crew-member --crew-member-id {crewMemberId} --outlet-id {outletId}', expect: 'accepted', events: ['crew member unlocked'] },
    { line: `crew sign-in-crew-member --phone +60123450201 --pin 135790 --pass ${PASS} --as customer`, expect: 'accepted', events: ['crew member signed in'] },
    { line: 'crew unlock-crew-member --crew-member-id {crewMemberId} --outlet-id {outletId}', expect: { refused: 'crew member not locked' } },
  ]),
});

const THIRD_LINK = '01b30000-0000-7000-8000-00000000c003';
const THIRD_TOKEN = 'kmtest-crew-link-token-0003-abcdefghijklmnop';

export const crewColleaguesRead = recipe("a crew member sees who works at their own outlet, and no one at another or who left", {
  intent: 'Aina and Ben are approved at KM Test, Chong at a second outlet. Aina reads her colleagues: herself and Ben, never Chong. Chong reads only himself. The owner ends Ben: Aina no longer sees him. The owner reads every outlet\'s rows, Ben\'s with no outlet.',
  steps: onClock(OPEN, [
    ...shop,
    { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "KM Two" --reporting-hour 0 --trading test --at ${OPEN}`, expect: 'accepted', events: [OutletSet.kind], capture: { otherOutletId: 'events.0.payload.outletId' } },
    ...ainaSteps,
    addLinkStep(SECOND_LINK, SECOND_TOKEN, '246801'),
    { line: `crew register-crew-member --token ${SECOND_TOKEN} --sign-up-pin 246801 --phone +60123450202 --name "Ben" --pin 112233 --as customer`, expect: 'accepted', events: ['crew member registered'], capture: { ben: 'events.0.payload.crewMemberId' } },
    { line: 'crew admit-crew-member --crew-member-id {ben} --outlet-id {outletId}', expect: 'accepted', events: ['crew member admitted'] },
    { line: `crew add-crew-sign-up-link --link-id ${THIRD_LINK} --outlet-id {otherOutletId} --token-hash ${secretHashOf('sign-up link', '', THIRD_TOKEN)} --pin 357911 --days 7 --at ${OPEN}`, expect: 'accepted', events: ['crew sign-up link added'] },
    { line: `crew register-crew-member --token ${THIRD_TOKEN} --sign-up-pin 357911 --phone +60123450203 --name "Chong" --pin 445566 --as customer`, expect: 'accepted', events: ['crew member registered'], capture: { chong: 'events.0.payload.crewMemberId' } },
    { line: 'crew admit-crew-member --crew-member-id {chong} --outlet-id {otherOutletId}', expect: 'accepted', events: ['crew member admitted'] },
    { line: 'crew show crew-colleagues --as crew:{crewMemberId}', expect: 'rows', row: { crewMemberId: '{ben}', outletId: '{outletId}' } },
    { line: 'crew show crew-colleagues --as crew:{crewMemberId}', expect: 'rows', row: { crewMemberId: '{crewMemberId}', outletId: '{outletId}' } },
    { line: 'crew show crew-colleagues --as crew:{crewMemberId}', expect: 'rows', noRow: { crewMemberId: '{chong}' } },
    { line: 'crew show crew-colleagues --as crew:{chong}', expect: 'rows', noRow: { crewMemberId: '{crewMemberId}' } },
    { line: 'crew show crew-colleagues --as crew:{chong}', expect: 'rows', row: { crewMemberId: '{chong}', outletId: '{otherOutletId}' } },
    { line: 'crew end-crew-member --crew-member-id {ben} --outlet-id {outletId}', expect: 'accepted', events: ['crew member ended'] },
    { line: 'crew show crew-colleagues --as crew:{crewMemberId}', expect: 'rows', noRow: { crewMemberId: '{ben}' } },
    { line: 'crew show crew-colleagues', expect: 'rows', row: { crewMemberId: '{ben}', outletId: null } },
  ]),
});

export const crewEnd = recipe('a manager ends a crew member who left: their sign-in stops at once', {
  journey: 'crew.end',
  intent: 'Aina is approved and signed in at KM Test. The owner ends her: her row reads ended and she leaves her colleagues\' list, her right PIN no longer signs her in, unlocking her is refused "crew member ended", and ending her twice is refused "crew member ended". Her pass is erased with the same command, so her phone is signed out at once (the browser test proves her pass is turned away).',
  steps: onClock(OPEN, [
    ...shop,
    ...ainaSteps,
    { line: `crew sign-in-crew-member --phone +60123450201 --pin 135790 --pass ${PASS} --as customer`, expect: 'accepted', events: ['crew member signed in'] },
    { line: 'crew end-crew-member --crew-member-id {crewMemberId} --outlet-id {outletId}', expect: 'accepted', events: ['crew member ended'] },
    { line: 'crew show crew-members', expect: 'rows', row: { crewMemberId: '{crewMemberId}', status: 'ended' } },
    { line: 'crew show crew-colleagues', expect: 'rows', row: { crewMemberId: '{crewMemberId}', outletId: null } },
    { line: `crew sign-in-crew-member --phone +60123450201 --pin 135790 --pass ${PASS} --as customer`, expect: 'accepted', events: [] },
    { line: 'crew unlock-crew-member --crew-member-id {crewMemberId} --outlet-id {outletId}', expect: { refused: 'crew member ended' } },
    { line: 'crew end-crew-member --crew-member-id {crewMemberId} --outlet-id {outletId}', expect: { refused: 'crew member ended' } },
  ]),
});
