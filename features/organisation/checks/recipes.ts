import { NOT_IN_YOUR_EDITION, cliName, stationLoginHash } from '@makan/contracts';
import { DraftStarted, PaymentAttempted, PickBase, PickSpice, ReceiptReprintAsked, ReprintReceipt, ReviewOrder, StartDraft, StartTenderAttempt, WeighBowl, draftPayments, feature as bill, issuedReceipts } from '../../bill-and-receipt/domain/index.ts';
import { feature as kitchen, kdsBoard } from '../../kitchen-display/domain/index.ts';
import { menuAtKioskStep, sampleItemFiles, sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { onClock, recipe } from '@makan/cli/kit';
import { AddStaff, StaffAdded, feature as staff } from '../../staff/domain/index.ts';
import { orchardCashierSteps, trxSteps } from './outlets.check.ts';

export const bindStation = recipe('a manager binds a device to an outlet as a cashier station', {
  intent: 'Bind the front cashier of TRX with the token its device holds; the device reads its own station through it. Binding it again with a new token replaces the old one, which no longer gets in.',
  journey: 'organisation.bind-station',
  steps: [
    ...trxSteps,
    { line: 'organisation bind-station --station-id trx-front --outlet-id {outletId} --name "Front cashier" --role cashier --token trx-front-token-one-00000000000000', events: ['station bound'] },
    { line: 'organisation show stations --as customer --at-station trx-front-token-one-00000000000000', expect: 'rows', row: { stationId: 'trx-front', outletId: '{outletId}', role: 'cashier' } },
    { line: 'organisation bind-station --station-id trx-front --outlet-id {outletId} --name "Front cashier" --role cashier --token trx-front-token-two-00000000000000', events: ['station bound'] },
    { line: 'organisation show stations --as customer --at-station trx-front-token-one-00000000000000', expect: { unauthenticated: 'unknown station' } },
    { line: 'organisation show stations --as customer --at-station trx-front-token-two-00000000000000', expect: 'rows', row: { stationId: 'trx-front' } },
  ],
});

/** A site logo as the cloud names an upload to organisation's site-logo slot, a 3:1 PNG at least 480 px wide: the upload and its size check are the cloud's (cloud/tests/media-slots.test.ts). */
const SITE_LOGO = '01a10000-0000-7000-8000-000000000c02.png';

export const siteLogo = recipe("an owner puts the site logo in its picture place, and every page that uses it reads it there", {
  intent: "The ordering site's logo is a single media slot: one picture, used in the site's header. Kampong Mala's owner has uploaded a 3:1 logo to it and points the slot at that upload; anyone reads the slot's picture from `media-slots`, as the site's pages do. A slot that holds many pictures (the brand logo) is not set this way, and the command is turned away as invalid.",
  steps: [
    { line: `organisation set-media-slot --feature organisation --slot site-logo --media-id ${SITE_LOGO}`, events: ['media slot set'] },
    { line: 'organisation show media-slots --as customer', expect: 'rows', row: { feature: 'organisation', slot: 'site-logo', mediaId: SITE_LOGO } },
    { line: `organisation set-media-slot --feature organisation --slot brand-logo --media-id ${SITE_LOGO}`, expect: { invalid: 'organisation has no single media slot brand-logo' } },
  ],
});

/** A logo as the cloud names an upload to organisation's brand-logo slot: a UUIDv7 and its extension. The upload itself is the cloud's (cloud/tests/brand-logo.test.ts): the terminal sends no bytes. */
const KM_LOGO = 'https://member.kampongmalamy.com/api/g/7ad97d00-67f9-4291-8666-1c2823ffa388/organisation/media/brand-logo/01a10000-0000-7000-8000-000000000b10.png';
/** The group's header photo, uploaded to organisation's header-photo slot (a JPEG). */
const KM_HEADER = 'https://member.kampongmalamy.com/api/g/7ad97d00-67f9-4291-8666-1c2823ffa388/organisation/media/header-photo/01a10000-0000-7000-8000-000000000b12.jpg';
/** The brand's square logo, uploaded to the same slot. */
const KM_SQUARE = 'https://member.kampongmalamy.com/api/g/7ad97d00-67f9-4291-8666-1c2823ffa388/organisation/media/brand-logo/01a10000-0000-7000-8000-000000000b11.png';

export const brandLogo = recipe("a manager puts the logo, uploaded to the brand-logo slot, on the group and on the brand", {
  intent: "Kampong Mala's manager has uploaded its logo to organisation's public brand-logo slot. They name the group with it, for the pages that belong to no one brand, like a plain sign-up. They set the brand with its name, the KM mark for where no logo shows, and the logo's URL; setting it again by its brand id changes that brand, not a new one, and keeps its mark and logo when none is given. The square logo, for square places like a member QR's centre, goes in the same slot; setting the brand without it keeps it, `--remove-square-logo` takes it away. Anyone reads both faces, as the member page's header does. The group's header photo, drawn behind the member page's band, goes in the header-photo slot (a JPEG is fine there); renaming keeps it, `--remove-header-photo` takes it away. Renaming the group keeps its logo; `--remove-logo` takes it away.",
  steps: [
    { line: `organisation name-group --name "Kampong Mala" --logo-url ${KM_LOGO}`, events: ['group named'] },
    { line: 'organisation show group-name --as customer', expect: 'rows', row: { name: 'Kampong Mala', logoUrl: KM_LOGO } },
    { line: `organisation set-brand --name "Kampong Mala" --mark KM --logo-url ${KM_LOGO}`, events: ['brand set'], capture: { brandId: 'events.0.payload.brandId' } },
    { line: 'organisation set-brand --brand-id {brandId} --name "Kampong Mala" --mark KM', events: ['brand set'] },
    { line: 'organisation show brands --as customer', expect: 'rows', row: { brandId: '{brandId}', name: 'Kampong Mala', mark: 'KM', logoUrl: KM_LOGO } },
    { line: `organisation set-brand --brand-id {brandId} --name "Kampong Mala" --square-logo-url ${KM_SQUARE}`, events: ['brand set'] },
    { line: 'organisation show brands --as customer', expect: 'rows', row: { brandId: '{brandId}', mark: 'KM', logoUrl: KM_LOGO, squareLogoUrl: KM_SQUARE } },
    { line: `organisation set-brand --brand-id {brandId} --name "Kampong Mala" --square-logo-url ${KM_SQUARE} --remove-square-logo`, expect: { refused: 'square logo given and removed' } },
    { line: 'organisation set-brand --brand-id {brandId} --name "Kampong Mala" --remove-square-logo', events: ['brand set'] },
    { line: 'organisation name-group --name "Kampong Mala Group"', events: ['group named'] },
    { line: 'organisation show group-name --as customer', expect: 'rows', row: { name: 'Kampong Mala Group', logoUrl: KM_LOGO } },
    { line: `organisation name-group --name "Kampong Mala Group" --square-logo-url ${KM_SQUARE}`, events: ['group named'] },
    { line: 'organisation show group-name --as customer', expect: 'rows', row: { name: 'Kampong Mala Group', logoUrl: KM_LOGO, squareLogoUrl: KM_SQUARE } },
    { line: `organisation name-group --name "Kampong Mala Group" --square-logo-url ${KM_SQUARE} --remove-square-logo`, expect: { refused: 'square logo given and removed' } },
    { line: `organisation name-group --name "Kampong Mala Group" --header-photo-url ${KM_HEADER}`, events: ['group named'] },
    { line: 'organisation show group-name --as customer', expect: 'rows', row: { name: 'Kampong Mala Group', logoUrl: KM_LOGO, squareLogoUrl: KM_SQUARE, headerPhotoUrl: KM_HEADER } },
    { line: `organisation name-group --name "Kampong Mala Group" --header-photo-url ${KM_HEADER} --remove-header-photo`, expect: { refused: 'header photo given and removed' } },
    { line: 'organisation name-group --name "Kampong Mala Group" --remove-header-photo', events: ['group named'] },
    { line: 'organisation name-group --name "Kampong Mala" --remove-logo', events: ['group named'] },
    { line: `organisation name-group --name "Kampong Mala" --logo-url ${KM_LOGO} --remove-logo`, expect: { refused: 'logo given and removed' } },
  ],
});

export const singaporeMarket = recipe('a Singapore group sets its market before its first brand', {
  intent: 'Set the group to Singapore on a fresh deploy, before any brand: its phone country, clock and currency follow from then on. Setting it again records nothing; moving it to Malaysia is refused.',
  steps: [
    { line: 'organisation set-market --market SG', events: ['market set'] },
    { line: 'organisation show market', expect: 'rows', row: { market: 'SG' } },
    { line: 'organisation set-market --market SG', expect: 'accepted' },
    { line: 'organisation set-market --market MY', expect: { refused: 'market already set' } },
    { line: 'organisation set-brand --name KampongMala', expect: 'accepted' },
    { line: 'organisation set-market --market MY', expect: { refused: 'market already set' } },
  ],
});

export const marketInUse = recipe('a group that already has a brand keeps trading as Malaysia', {
  intent: 'A group that added its brand before setting a market trades as Malaysia, and setting Singapore afterwards is refused: its amounts are already in ringgit.',
  steps: [
    { line: 'organisation set-brand --name KampongMala', expect: 'accepted' },
    { line: 'organisation set-market --market SG', expect: { refused: 'market already in use' } },
    { line: 'organisation set-market --market MY', expect: 'accepted' },
  ],
});

export const outletAbroad = recipe('a Malaysian group opens an outlet in Singapore', {
  intent: "A group that trades as Malaysia adds Orchard, an outlet in Singapore, with its front cashier: that outlet trades in Singapore's clock and currency, the group and its other outlets stay Malaysian, and the group's own country still cannot move.",
  steps: [
    ...trxSteps,
    ...orchardCashierSteps,
    { line: 'organisation show outlets --outlet-id {orchardId}', expect: 'rows', row: { name: 'Orchard', market: 'SG' } },
    { line: 'organisation set-outlet --outlet-id {orchardId} --brand-id {brandId} --name Orchard --reporting-hour 4 --market MY', expect: { refused: 'market already set' } },
    { line: 'organisation set-market --market SG', expect: { refused: 'market already in use' } },
  ],
});

export const reportingHourMoves = recipe('an outlet changes the hour its business day closes only when both hours have the same day open', {
  intent: "TRX's business day closes at 4 am. At 3 am on 8 December the owner tries to move it to midnight: at 4 am TRX is still on 7 December, at midnight it would be on the 8th, so the change would close the open day early, and it is refused. At 10 am both hours are on the 8th, and the same change is taken: it takes effect at the day's own end.",
  steps: onClock('2026-12-08T03:00:00+08:00', [
    ...trxSteps,
    { line: 'organisation set-outlet --outlet-id {outletId} --brand-id {brandId} --name TRX --reporting-hour 0', expect: { refused: 'business day would move' } },
    { line: 'organisation show outlets --outlet-id {outletId}', expect: 'rows', row: { outletId: '{outletId}', reportingHour: 4 } },
    { line: 'organisation set-outlet --outlet-id {outletId} --brand-id {brandId} --name TRX --reporting-hour 0 --at 2026-12-08T10:00:00+08:00', expect: 'accepted', events: ['outlet set'] },
    { line: 'organisation show outlets --outlet-id {outletId}', expect: 'rows', row: { outletId: '{outletId}', reportingHour: 0 } },
  ]),
});

export const outletByHand = recipe('a brand and its outlet from the terminal', {
  intent: 'Add the Kampong Mala brand and its TRX outlet, whose business day closes at 4 am, then list the outlets.',
  steps: [
    ...trxSteps,
    { line: 'organisation show outlets', expect: 'rows', row: { outletId: '{outletId}', brandId: '{brandId}', reportingHour: 4 } },
  ],
});

export const customHost = recipe('our ops give the group a host of its own domain for its customer pages', {
  journey: 'organisation.custom-host',
  intent: "Our ops add member.kampongmalamy.com for Kampong Mala: the hosts list shows it held, so its join and member pages open there with no group id and its card QR codes carry it. Adding it again records nothing; removing a host it never held is refused. A host another group holds is refused 'host taken', and a manager adding one is not allowed: the cloud tests and the browser test on a mapped host prove that part and the serving, since the emulator holds one group.",
  steps: [
    { line: 'organisation add-host --host member.kampongmalamy.com --as system:ops', events: ['host added'] },
    { line: 'organisation show hosts', expect: 'rows', row: { host: 'member.kampongmalamy.com', removedAt: null } },
    { line: 'organisation add-host --host Member.KampongMalaMY.com --as system:ops', expect: 'accepted' },
    { line: 'organisation remove-host --host order.kampongmalamy.com --as system:ops', expect: { refused: 'unknown host' } },
    { line: 'organisation add-host --host order.kampongmalamy.com', expect: 'not allowed' },
  ],
});

const [addMenuItem, posCommand] = sampleMenuSteps;

export const wmsAloneEdition = recipe('our ops set a group to run WMS alone, and a command of the POS pillar is refused until it runs the suite again', {
  intent:
    "Kampong Mala bought WMS alone: our ops set its edition, and the edition row shows it. A menu item is the kernel's, since WMS recipes point at it, so it is still added; putting it on sale, a POS command, is then refused 'not in your edition', while the group's own brand, the kernel, is still set. A manager may not change the edition. Once our ops set the whole suite again the same menu item goes on sale: a group nobody has set runs the suite, so a group already live keeps working.",
  journey: 'organisation.edition',
  files: sampleItemFiles,
  steps: [
    { line: 'organisation set-edition --edition "WMS alone" --as system:ops', events: ['edition set'] },
    { line: 'organisation show edition', expect: 'rows', row: { edition: 'WMS alone' } },
    addMenuItem,
    { line: posCommand.line, expect: { refused: NOT_IN_YOUR_EDITION } },
    { line: 'organisation set-brand --name KampongMala', expect: 'accepted', events: ['brand set'] },
    { line: 'organisation set-edition --edition suite', expect: 'not allowed' },
    { line: 'organisation set-edition --edition suite --as system:ops', events: ['edition set'] },
    { line: posCommand.line, expect: 'accepted' },
  ],
});

/**
 * The demo shop set up at one instant (`--at`): KampongMala, KM Test (a test
 * outlet, reporting hour 0) captured as {outletId}, and u1 (receipt letters
 * A), u2 (B), kds-1 and kds-2 bound to it, so a recipe of another feature that pins its clock starts from
 * the shop its stations trade at.
 */
export const demoShopSteps = (at: string) => shopSteps(at, false);

/** The hashes of the pairing QRs kiosk u1 shows at its first set-up and at its resets, which the manager scans. */
const U1_CLAIM = 'c1'.repeat(32);
const U1_RESET_CLAIM = 'c2'.repeat(32);
const U1_SECOND_RESET_CLAIM = 'c4'.repeat(32);

/** The command center sets kiosk u1 of KM Test, with receipt letters A, and the manager scans its pairing QR: no token. */
const u1ByScan = (at: string) =>
  [
    { line: `organisation set-station --station-id u1 --outlet-id {outletId} --name "u1" --role unattended --station-code A --at ${at}`, expect: 'accepted' as const, events: ['station set'] },
    { line: `organisation bind-station --station-id u1 --outlet-id {outletId} --claim-hash ${U1_CLAIM} --at ${at}`, expect: 'accepted' as const, events: ['station bound'] },
  ] as const;

/**
 * The demo shop with kiosk u1 set by the command center and bound by a scan,
 * not a token: the shop a station upload recipe starts from, so the claim
 * route can take u1's series.
 */
const kioskShopSteps = (at: string) => shopSteps(at, true);

const shopSteps = (at: string, scanU1: boolean) =>
  [
    { line: `organisation set-brand --name KampongMala --at ${at}`, expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
    { line: `organisation set-outlet --brand-id {brandId} --name "KM Test" --reporting-hour 0 --trading test --at ${at}`, expect: 'accepted', events: ['outlet set'], capture: { outletId: 'events.0.payload.outletId' } },
    ...(scanU1 ? u1ByScan(at) : []),
    ...([['u1', 'A'], ['u2', 'B'], ['kds-1', null], ['kds-2', null]] as const)
      .filter(([station]) => !scanU1 || station !== 'u1')
      .map(([station, letters]) => ({
        line: `organisation bind-station --station-id ${station} --outlet-id {outletId} --name "${station}" --role ${station.startsWith('kds') ? 'kds' : 'unattended'}${letters === null ? '' : ` --station-code ${letters}`} --token demo-shop-recipe-station-token-${station} --at ${at}`,
        expect: 'accepted' as const,
        events: ['station bound'],
      })),
  ] as const;

/** The group's close style set at `at`, or KM Test's own ({outletId}, `group` to follow the group): what a business-day recipe sets before closing a day. */
export const groupClosingStep = (at: string, closeStyle: 'fixed' | 'flexible') => ({ line: `organisation set-group-closing --close-style ${closeStyle} --at ${at}`, expect: 'accepted', events: ['group closing set'] }) as const;
export const outletClosingStep = (at: string, closeStyle: 'fixed' | 'flexible' | 'group') => ({ line: `organisation set-outlet-closing --outlet-id {outletId} --close-style ${closeStyle} --at ${at}`, expect: 'accepted', events: ['outlet closing set'] }) as const;
/** A look at the closings at `at` that finds `row`. */
export const closingsStep = (at: string, row: Readonly<Record<string, unknown>>) => ({ line: `organisation show closings --at ${at}`, expect: 'rows', row }) as const;

export const demoShop = recipe('the demo shop: a test outlet with two unattended stations and two kitchen displays', {
  intent:
    "Add KM Test, a test outlet whose business day closes at midnight, and bind two unattended stations (u1, u2) and two kitchen displays (kds-1 for the whole order, kds-2 for the soup team) to it: what `pnpm dev` and the kiosk demo start from. Its sales never reach reports or points, and it can never turn live; nothing here touches a live outlet. The station app in a laptop browser runs the same shop on its own emulators (packages/station's demo shop).",
  steps: [
    { line: 'organisation set-brand --name KampongMala', expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
    { line: 'organisation set-outlet --brand-id {brandId} --name "KM Test" --reporting-hour 0 --trading test', events: ['outlet set'], capture: { outletId: 'events.0.payload.outletId' } },
    { line: 'organisation bind-station --station-id u1 --outlet-id {outletId} --name "Station 1" --role unattended --station-code A --token demo-shop-u1-token-0000000000000000', events: ['station bound'] },
    { line: 'organisation bind-station --station-id u2 --outlet-id {outletId} --name "Station 2" --role unattended --station-code B --token demo-shop-u2-token-0000000000000000', events: ['station bound'] },
    { line: 'organisation bind-station --station-id kds-1 --outlet-id {outletId} --name "Kitchen" --role kds --token demo-shop-kds-token-000000000000000', events: ['station bound'] },
    { line: 'organisation bind-station --station-id kds-2 --outlet-id {outletId} --name "Soup" --role kds --token demo-shop-kds2-token-00000000000000', events: ['station bound'] },
    { line: 'organisation show outlets --outlet-id {outletId}', expect: 'rows', row: { name: 'KM Test', reportingHour: 0, trading: 'test' } },
    { line: 'organisation show stations --outlet-id {outletId}', expect: 'rows', row: { stationId: 'u1', role: 'unattended' } },
    { line: 'organisation set-outlet --outlet-id {outletId} --brand-id {brandId} --name "KM Test" --reporting-hour 0 --trading live', expect: { refused: 'trading mode fixed' } },
  ],
});

/** The logins kiosk u1 makes at its first set-up and at its resets, and their hashes as the claim route passes them on. */
const U1_LOGINS = { first: 'u1-first-kiosk-login-000000000000000000', second: 'u1-second-kiosk-login-00000000000000000' } as const;
const U1_FIRST_LOGIN = stationLoginHash(U1_LOGINS.first);
const U1_SECOND_LOGIN = stationLoginHash(U1_LOGINS.second);
const U1_THIRD_LOGIN = 'c3'.repeat(32);

/** `take series` as the claim route issues it for kiosk u1, as the system (a flag left out where a kiosk or the cloud holds nothing). */
const takeLine = (series: number, loginHash: string, holds?: { holdsPrevious: number; holdsSeries: number }, uploadedSeries?: number) =>
  [
    `organisation take-series --station-id u1 --series ${String(series)} --login-hash ${loginHash}`,
    ...(holds ? [`--holds-previous ${String(holds.holdsPrevious)} --holds-series ${String(holds.holdsSeries)}`] : []),
    ...(uploadedSeries === undefined ? [] : [`--uploaded-series ${String(uploadedSeries)}`]),
    '--as system:station-claim',
  ].join(' ');
const takes = {
  first: takeLine(1, U1_FIRST_LOGIN),
  // u1@1 ends at sequence 10 after its paid order: what u1's `series started` names when it boots on series 2.
  secondKept: takeLine(2, U1_SECOND_LOGIN, { holdsPrevious: 10, holdsSeries: 1 }, 1),
  firstWiped: takeLine(1, U1_SECOND_LOGIN, undefined, 1),
  secondWiped: takeLine(2, U1_SECOND_LOGIN, undefined, 1),
};

/** The claim route takes u1's series. */
const takeStep = (take: keyof typeof takes) => ({ line: takes[take], expect: 'accepted', events: ['series taken'] }) as const;

/** The manager scans u1's new pairing QR at KM Test: a reset, its next series. */
const rebindU1Step = { line: `organisation bind-station --station-id u1 --outlet-id {outletId} --claim-hash ${U1_RESET_CLAIM}`, expect: 'accepted', events: ['station bound'] } as const;

const startDraft = `${bill.name} ${cliName(StartDraft.kind)} --station u1`;
/** The business day the station upload recipes run on, from its first step. */
const DAY = '2026-11-19T09:00:00+08:00';

/** Buzzer 12, clip 31, dine in: the `service` a paid order of kiosk u1 is paid with (`--from service.json`). */
const paidOrderFiles = { ...sampleItemFiles, 'service.json': JSON.stringify({ service: { buzzer: 12, clips: [31], dining: 'dine in' } }) };

const payByCard = (draft: string) => `${bill.name} ${cliName(StartTenderAttempt.kind)} --draft-id {${draft}} --rail card --from service.json --station u1`;

/** Kiosk u1 takes an order on its own, Signature mala at medium spice, 486 g, and the diner pays by card on the terminal's emulator: `{<draft>}` is the order. */
const paidOrderSteps = (draft: string) =>
  [
    { line: startDraft, expect: 'accepted', events: [DraftStarted.kind], capture: { [draft]: 'events.0.payload.draftId' } },
    { line: `${bill.name} ${cliName(PickBase.kind)} --draft-id {${draft}} --item-id {baseId} --station u1`, expect: 'accepted' },
    { line: `${bill.name} ${cliName(PickSpice.kind)} --draft-id {${draft}} --item-id {spiceId} --station u1`, expect: 'accepted' },
    { line: 'seam scale feed 0' },
    { line: 'seam scale feed 486' },
    { line: `${bill.name} ${cliName(WeighBowl.kind)} --draft-id {${draft}} --station u1`, expect: 'accepted' },
    { line: `${bill.name} ${cliName(ReviewOrder.kind)} --draft-id {${draft}} --station u1`, expect: 'accepted' },
    { line: 'seam card-terminal arm approve' },
    { line: payByCard(draft), expect: 'accepted', events: [PaymentAttempted.kind] },
  ] as const;

/** The receipt number kiosk u1 gave the bill of `{<draft>}`, as u1 holds it. */
const receiptStep = (draft: string, receiptNumber: string) => ({ line: `${bill.name} show ${draftPayments.name} --station u1`, expect: 'rows', row: { draftId: `{${draft}}`, bill: { receiptNumber } } }) as const;

/** Kiosk u1 takes its turn at `at`, sending what it holds unsent to the cloud with `login` (the login the cloud's row says it holds when left out). */
const u1SendsStep = (at: string, login?: string) => ({ line: `${bill.name} show ${draftPayments.name} --station u1${login === undefined ? '' : ` --at-station ${login}`} --at ${at}`, expect: 'rows' }) as const;
/** What the cloud holds of kiosk u1's bills at `at`: the bill of `{<draft>}` under its receipt number, or none. */
const inTheCloudStep = (at: string, draft: string, receiptNumber: string | null) =>
  ({ line: `${bill.name} show ${draftPayments.name} --at ${at}`, expect: 'rows', ...(receiptNumber === null ? { noRow: { draftId: `{${draft}}` } } : { row: { draftId: `{${draft}}`, bill: { receiptNumber } } }) }) as const;

export const kioskReplaced = recipe('a kiosk bound again starts a new series; its old login may only send its unsent sales; a rename is not a reset', {
  journey: 'organisation.kiosk-replaced',
  intent:
    "Kiosk u1 holds the menu, then loses the internet, so its sales stay on it. It took series 1 and sold a bill, receipt A-20261119-0001 (its receipt letters A). The manager binds it again (a reset): u1 takes series 2 with a new login, saying it still holds series 1 through its last sequence. The first login is upload only for 7 days: it signs in as nothing, so it is refused a sale and a pull; the second is current. Taking series 2 again is refused. Renaming u1 changes only its name: the series stays 2. u1 then boots on series 2: its store keeps u1@1 and writes u1@2 from sequence 1, with `series started` before any sale, and its next bill the same day is receipt A2-20261119-0001, its counter from 1, so no receipt number of series 1 is used again. A second reset two days later keeps both closed series, each until its own 7 days are up, so neither is cut off early (D-026 shape addendum 8). The internet comes back: on day 6 the first login still sends series 1's unsent bill, and the cloud holds it under A-20261119-0001, but not series 2's, which is not its own; on day 8 after the second reset the second login sends nothing more. The kiosk then sends series 2 on its current login, and the cloud holds each bill once under its own receipt number: nothing the cloud already held was written again.",
  files: paidOrderFiles,
  steps: onClock(DAY, [
    ...kioskShopSteps(DAY),
    takeStep('first'),
    ...sampleMenuSteps,
    // u1 holds the menu, then loses the internet: its sales stay on it until it sends them.
    menuAtKioskStep({ name: 'White rice', price: { unitPrice: 150 } }),
    { line: 'seam cloud-link arm offline' },
    ...paidOrderSteps('firstOrder'),
    receiptStep('firstOrder', 'A-20261119-0001'),
    rebindU1Step,
    takeStep('secondKept'),
    // From the reset the first login signs in as nothing, so it can neither sell nor pull; the second signs in.
    { line: `organisation show stations --as customer --at-station ${U1_LOGINS.first}`, expect: { unauthenticated: 'unknown station' } },
    { line: `organisation show stations --as customer --at-station ${U1_LOGINS.second}`, expect: 'rows', row: { stationId: 'u1', series: 2 } },
    { line: 'organisation show station-logins --station-id u1', expect: 'rows', row: { loginHash: U1_SECOND_LOGIN, form: 'login', stationId: 'u1', outletId: '{outletId}', series: 2 } },
    { line: 'organisation show station-logins --station-id u1', expect: 'rows', row: { loginHash: U1_FIRST_LOGIN, form: 'login', series: 1 } },
    { line: 'organisation show stations --station-id u1', expect: 'rows', row: { series: 2, loginHash: U1_SECOND_LOGIN, uploadOnly: [{ series: 1, loginHash: U1_FIRST_LOGIN, uploadUntil: '2026-11-26T01:00:00.000+00:00' }] } },
    { line: takes.secondKept, expect: { refused: 'series already taken' } },
    { line: 'organisation rename-station --station-id u1 --outlet-id {outletId} --name "Kiosk B"', expect: 'accepted', events: ['station renamed'] },
    { line: 'organisation show stations --station-id u1', expect: 'rows', row: { name: 'Kiosk B', stationCode: 'A', series: 2, loginHash: U1_SECOND_LOGIN } },
    { line: 'organisation show station-logins --station-id u1', expect: 'rows', row: { loginHash: U1_SECOND_LOGIN, series: 2 } },
    // u1 boots on series 2: its store rolls to u1@2, marks where u1@1 ends, and its counter starts again under A2. The rename kept its letters.
    ...paidOrderSteps('secondOrder'),
    receiptStep('secondOrder', 'A2-20261119-0001'),
    { line: 'seam station-event-store inbox --key "series started"' },
    // The KDS holds both orders, each its own ticket: series 2 wrote over nothing the KDS held.
    { line: `${kitchen.name} show ${kdsBoard.name} --station kds-1`, expect: 'rows', row: { open: [{ callNumber: 12, clips: [31] }, { callNumber: 12, clips: [31] }] } },
    // The second reset shows a new QR: the first reset's was spent by series 2's take.
    { ...rebindU1Step, line: `${rebindU1Step.line.replace(U1_RESET_CLAIM, U1_SECOND_RESET_CLAIM)} --at 2026-11-21T09:00:00+08:00` },
    { line: takeLine(3, U1_THIRD_LOGIN, { holdsPrevious: 0, holdsSeries: 2 }, 2), expect: 'accepted', events: ['series taken'] },
    {
      line: 'organisation show stations --station-id u1',
      expect: 'rows',
      row: { series: 3, uploadOnly: [{ series: 1, loginHash: U1_FIRST_LOGIN, uploadUntil: '2026-11-26T01:00:00.000+00:00' }, { series: 2, loginHash: U1_SECOND_LOGIN, uploadUntil: '2026-11-28T01:00:00.000+00:00' }] },
    },
    // The internet is back on day 6 after the first reset. The old kiosk sends with its first login: series 1 lands, series 2 is not its own.
    { line: 'seam cloud-link arm answers --at 2026-11-25T09:00:00+08:00' },
    inTheCloudStep('2026-11-25T09:00:00+08:00', 'firstOrder', null),
    u1SendsStep('2026-11-25T09:00:00+08:00', U1_LOGINS.first),
    inTheCloudStep('2026-11-25T09:00:00+08:00', 'firstOrder', 'A-20261119-0001'),
    inTheCloudStep('2026-11-25T09:00:00+08:00', 'secondOrder', null),
    // Day 8 after the second reset: the second login's 7 days are up, so it sends nothing more.
    u1SendsStep('2026-11-29T10:00:00+08:00', U1_LOGINS.second),
    inTheCloudStep('2026-11-29T10:00:00+08:00', 'secondOrder', null),
    // The kiosk sends series 2 on its current login: each bill is held once, under its own receipt number.
    u1SendsStep('2026-11-29T10:01:00+08:00'),
    inTheCloudStep('2026-11-29T10:01:00+08:00', 'secondOrder', 'A2-20261119-0001'),
    inTheCloudStep('2026-11-29T10:01:00+08:00', 'firstOrder', 'A-20261119-0001'),
  ]),
});

/** u1 starts an order at `at` as a diner, capturing its draft as `{<name>}`. */
const saleStep = (name: string, at: string) => ({ line: `${startDraft} --at ${at}`, expect: 'accepted', events: [DraftStarted.kind], capture: { [name]: 'events.0.payload.draftId' } }) as const;
/** What the cloud holds of kiosk u1's orders at `at`: the order `{<draft>}` or none. */
const orderInTheCloudStep = (at: string, draft: string, held: boolean) => ({ line: `${bill.name} show ${draftPayments.name} --at ${at}`, expect: 'rows', ...(held ? { row: { draftId: `{${draft}}` } } : { noRow: { draftId: `{${draft}}` } }) }) as const;

const bindU1AtTrxStep = { line: 'organisation bind-station --station-id u1 --outlet-id {outletId} --name "Kiosk 1" --role unattended --station-code A --token demo-shop-recipe-station-token-u1', expect: 'accepted', events: ['station bound'] } as const;

export const liveSalesCount = recipe("a kiosk at a live outlet sells live: its order lands in the cloud, and it takes no card on a terminal that is not live", {
  intent:
    "Kiosk u1 is bound at TRX, a live outlet, so it trades as TRX does and stamps its sales live. A diner orders, and the kiosk refuses the card on its terminal, which is an emulator, not a live one: a live outlet charges real money only through a live terminal. The kiosk sends the order and the cloud holds it, keeping nothing aside: it fits TRX's trading.",
  files: paidOrderFiles,
  steps: onClock(DAY, [
    ...trxSteps,
    bindU1AtTrxStep,
    ...sampleMenuSteps,
    ...paidOrderSteps('sale').slice(0, -1),
    { line: payByCard('sale'), expect: { refused: 'terminal not live' } },
    u1SendsStep('2026-11-19T09:10:00+08:00'),
    orderInTheCloudStep('2026-11-19T09:10:00+08:00', 'sale', true),
    { line: 'organisation show kept-aside-events --stream u1@1', expect: 'rows', noRow: { stationId: 'u1' } },
  ]),
});

export const testSalesKeptAside = recipe("a kiosk's test sales never count at a live outlet: the cloud keeps each aside and lands what follows, and a fourth in one day holds the kiosk back until the owner resumes it", {
  intent:
    "Kiosk u1 starts on the demo shop's binding, a test outlet, so it stamps every sale test. It has no internet and sells four orders, which stay on it. Before it sends them, the manager binds it at TRX, a live outlet. Each order it then sends was sold at the demo shop's test outlet, so it fits neither TRX's outlet nor its trading, so the cloud keeps that append aside, whole, with why and the money it read, books none of it, and moves past it, so the next one is decided at once: a test sale never counts as a live one. The fourth append kept aside in one business day trips the safety stop: the cloud keeps no more aside and holds u1's stream back at it, so its later sales wait. The owner resumes it with a reason once the binding is fixed; the day's count starts again, so the waiting sales are kept aside again.",
  files: sampleItemFiles,
  steps: onClock(DAY, [
    ...trxSteps,
    ...sampleMenuSteps,
    { line: 'seam cloud-link arm offline' },
    saleStep('first', '2026-11-19T09:01:00+08:00'),
    saleStep('second', '2026-11-19T09:02:00+08:00'),
    saleStep('third', '2026-11-19T09:03:00+08:00'),
    saleStep('fourth', '2026-11-19T09:04:00+08:00'),
    bindU1AtTrxStep,
    { line: 'seam cloud-link arm answers' },
    u1SendsStep('2026-11-19T09:05:00+08:00'),
    orderInTheCloudStep('2026-11-19T09:05:00+08:00', 'first', false),
    { line: 'organisation show kept-aside-events --stream u1@1', expect: 'rows', row: { stationId: 'u1', why: 'does not fit', money: null, shelvedOn: '2026-11-19' } },
    { line: 'organisation show held-streams --station-id u1', expect: 'rows', row: { stream: 'u1@1', held: true, keptAsideToday: 3 } },
    orderInTheCloudStep('2026-11-19T09:05:00+08:00', 'fourth', false),
    { line: 'organisation resume-held-stream --stream u1@1 --reason "u1 is bound at TRX, its own outlet" --at 2026-11-19T10:00:00+08:00', expect: 'accepted', events: ['held stream resumed'] },
    { line: 'organisation resume-held-stream --stream u1@1 --reason "u1 is bound at TRX, its own outlet" --at 2026-11-19T10:00:00+08:00', expect: { refused: 'not held back' } },
    u1SendsStep('2026-11-19T10:01:00+08:00'),
    { line: 'organisation show kept-aside-events --stream u1@1', expect: 'rows', row: { fromSequence: 4, why: 'does not fit', keptAt: '2026-11-19T02:01:00.000Z' } },
    { line: 'organisation show held-streams --station-id u1 --at 2026-11-19T10:01:00+08:00', expect: 'rows', row: { stream: 'u1@1', held: false, heldAt: null } },
    orderInTheCloudStep('2026-11-19T10:01:00+08:00', 'fourth', false),
  ]),
});

// organisation.empty-kiosk-refused, not proven yet: device pairing (unit 5) asserts the wiped kiosk opening no sales and showing its QR again, once the claim's answer reaches the device; the store per series cannot tell a wiped store from a new one.
export const emptyKioskRefused = recipe('a kiosk whose storage was wiped opens no sales and asks to be bound again', {
  intent:
    'Kiosk u1 took series 1, then its storage was wiped. Taking series 1 again takes nothing: the series is taken, so it is refused and the kiosk shows a new pairing QR. The manager scans it, a reset, and the wiped kiosk takes series 2 holding nothing.',
  steps: onClock(DAY, [
    ...kioskShopSteps(DAY),
    takeStep('first'),
    { line: takes.firstWiped, expect: { refused: 'series already taken' } },
    rebindU1Step,
    takeStep('secondWiped'),
    { line: 'organisation show station-logins --station-id u1', expect: 'rows', row: { loginHash: U1_SECOND_LOGIN, series: 2 } },
  ]),
});

/** The login kiosk u1 made at its first set-up, which a thief now holds, and the login of the device that replaces it. */
const U1_STOLEN_LOGIN = 'u1-first-kiosk-login-the-thief-now-holds';
const U1_REPLACEMENT_LOGIN = 'u1-replacement-kiosk-login-0000000000000';
const unbindU1 = (reason: string) => `organisation unbind-station --station-id u1 --outlet-id {outletId} --reason "${reason}"`;
const asStolenKiosk = `organisation show stations --as customer --at-station ${U1_STOLEN_LOGIN}`;

// organisation.unbind-station, not proven yet: its later units assert the unbind from the command center page, the gap in the nightly reconciliation and a KDS unbind; the ingest route's tests prove the refused upload.
export const stationUnbound = recipe('a manager unbinds a lost or stolen kiosk: its login can neither sell nor send from that moment, and a new device scanned onto the station starts the next series', {
  intent:
    "Kiosk u1 of KM Test took series 1 and signs in with its login. Overnight it is stolen. The manager unbinds u1 with a reason (a reason under 10 characters is refused): from that moment its login gets nothing, with no 7 days as after a reset, and u1 stays on the outlet's list with its letters and its series. Unbinding it again records nothing. The manager scans a device onto u1, then unbinds it before the device claims (the wrong device): that scan is cut too, and the device's take is refused, but its pairing QR is freed, so the manager sets kiosk u3 and scans the same device onto it, the station it was meant for. A scan of the replacement starts series 3: the stolen login gets no 7 days and still gets nothing. The stolen login signs in as nothing, so it can neither sell nor pull; the ingest route's tests prove its refused upload.",
  steps: onClock(DAY, [
    ...kioskShopSteps(DAY),
    { line: takeLine(1, stationLoginHash(U1_STOLEN_LOGIN)), expect: 'accepted', events: ['series taken'] },
    { line: asStolenKiosk, expect: 'rows', row: { stationId: 'u1' } },
    { line: unbindU1('stolen'), expect: { refused: 'reason missing' } },
    { line: unbindU1('The kiosk was stolen overnight'), expect: 'accepted', events: ['station unbound'] },
    { line: 'organisation show stations --station-id u1', expect: 'rows', row: { stationCode: 'A', series: 1, loginHash: null, uploadOnly: [] } },
    { line: asStolenKiosk, expect: { unauthenticated: 'unknown station' } },
    { line: unbindU1('The kiosk was stolen overnight'), expect: 'accepted', events: [] },
    rebindU1Step,
    { line: unbindU1('Scanned the wrong device onto u1'), expect: 'accepted', events: ['station unbound'] },
    { line: takeLine(2, stationLoginHash(U1_REPLACEMENT_LOGIN)), expect: { refused: 'station not bound' } },
    { line: 'organisation set-station --station-id u3 --outlet-id {outletId} --name "u3" --role unattended --station-code C', expect: 'accepted', events: ['station set'] },
    { line: `organisation bind-station --station-id u3 --outlet-id {outletId} --claim-hash ${U1_RESET_CLAIM}`, expect: 'accepted', events: ['station bound'] },
    { line: 'organisation show stations --station-id u3', expect: 'rows', row: { stationCode: 'C', series: 1, claimHash: U1_RESET_CLAIM } },
    { ...rebindU1Step, line: rebindU1Step.line.replace(U1_RESET_CLAIM, U1_SECOND_RESET_CLAIM) },
    { line: takeLine(3, stationLoginHash(U1_REPLACEMENT_LOGIN)), expect: 'accepted', events: ['series taken'] },
    { line: 'organisation show stations --station-id u1', expect: 'rows', row: { series: 3, loginHash: stationLoginHash(U1_REPLACEMENT_LOGIN), uploadOnly: [], unboundAt: null } },
    { line: `organisation show stations --as customer --at-station ${U1_REPLACEMENT_LOGIN}`, expect: 'rows', row: { stationId: 'u1' } },
    { line: asStolenKiosk, expect: { unauthenticated: 'unknown station' } },
  ]),
});

const WAREHOUSE = '01a20000-0000-7000-8000-0000000c0a01';
const OTHER_WAREHOUSE = '01a20000-0000-7000-8000-0000000c0a02';
const PHONE_CLAIM = 'a7'.repeat(32);
const PHONE_LOGIN = 'w1-warehouse-phone-login-00000000000000';
const asPhone = `organisation show stations --as customer --at-station ${PHONE_LOGIN}`;

export const stockStation = recipe('a manager pairs a phone as a stock station to a warehouse stock location, in a group with no outlets, and unbinding it stops it at once', {
  intent:
    "A group with no outlets keeps stock in a warehouse. The owner sets station w1 at the warehouse's stock location as a stock station, scans the phone's pairing QR onto it as onto a kiosk, and the phone takes its series and signs in: its station names the stock location and no outlet. A scan naming another stock location is refused. The phone is lost: the owner unbinds w1 with a reason, and from that moment its login gets nothing. The stock location is WMS's: organisation records the binding without checking it.",
  journey: 'organisation.stock-station',
  steps: [
    { line: `organisation set-station --station-id w1 --stock-location-id ${WAREHOUSE} --name "Warehouse phone" --role stock --station-code W`, expect: 'accepted', events: ['station set'] },
    { line: `organisation bind-station --station-id w1 --stock-location-id ${OTHER_WAREHOUSE} --claim-hash ${PHONE_CLAIM}`, expect: { refused: 'station in another stock location' } },
    { line: `organisation bind-station --station-id w1 --stock-location-id ${WAREHOUSE} --claim-hash ${PHONE_CLAIM}`, expect: 'accepted', events: ['station bound'] },
    { line: `organisation take-series --station-id w1 --series 1 --login-hash ${stationLoginHash(PHONE_LOGIN)} --as system:station-claim`, expect: 'accepted', events: ['series taken'] },
    { line: asPhone, expect: 'rows', row: { stationId: 'w1', stockLocationId: WAREHOUSE, role: 'stock', series: 1 } },
    { line: `organisation unbind-station --station-id w1 --stock-location-id ${WAREHOUSE} --reason "The phone was lost in the warehouse"`, expect: 'accepted', events: ['station unbound'] },
    { line: asPhone, expect: { unauthenticated: 'unknown station' } },
  ],
});

/**
 * The step that makes `staffId` the outlet manager of the outlet a recipe
 * captured as `{<outlet>}`, issued by the emulator's owner (`--as staff`):
 * how another feature's recipe acts as an outlet manager, with
 * `--as staff:<staffId>` after it (staff-roles R1, R9).
 */
export const outletManagerStep = (staffId: string, outlet = 'outletId') => ({ line: `${staff.name} ${cliName(AddStaff.kind)} --staff-id ${staffId} --role outlet-manager --outlet-ids {${outlet}}`, expect: 'accepted' as const, events: [StaffAdded.kind] });

const KM_LEGAL_ENTITY = {
  registeredName: 'KM Demo Sdn. Bhd.',
  ssmNumber: '202601000123',
  oldSsmNumber: '1478758-K',
  tin: 'C1000000000',
  sst: null,
  msicCode: '56101',
  businessActivity: 'Restaurant',
  address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
};
const KM_SENT = { ...KM_LEGAL_ENTITY, contactNumber: '+60123450100' };
const KM_SST = { number: 'W10-2701-32000001', from: '2027-01-01', until: null };
const UNKNOWN_LEGAL_ENTITY = '01a20000-0000-7000-8000-0000000e0e99';

export const legalEntity = recipe("the owner records a legal entity of the group and the one an outlet trades under, the first from the business day open now and each change from the next", {
  journey: 'organisation.legal-entity',
  intent:
    "Kampong Mala's owner records the legal entity behind TRX at 10:00 on 8 December: its registered name, SSM number in both forms, TIN, MSIC code, business activity, contact number and address, not yet registered for SST. TRX's business day 8 December is open, so the legal entity applies from it, and so does TRX's first legal entity, set the same morning. Its contact number is personal: the row never holds it, and the owner sees it whole only through a reveal, which is recorded, and no version of the row holds one. Each change is recorded with the owner and the time. At 15:00 on 10 December it registers for SST from 1 January and gives a new contact number: the change is a new version from TRX's next business day, 11 December, and the version before it stays for the days up to then. The same day TRX moves to a second legal entity, also from 11 December: the outlet keeps both, each with its first day, and the owner and the time are recorded. Another legal entity with TRX's SSM number, in either form, is refused, as is an id the group never set, a TIN not of a non-individual's form (an individual's IG TIN) and a Singapore outlet set to this Malaysian legal entity.",
  files: {
    'km-legal-entity.json': JSON.stringify(KM_SENT),
    'km-legal-entity-sst.json': JSON.stringify({ ...KM_SENT, sst: KM_SST, contactNumber: '+60123450101' }),
    'km-same-ssm.json': JSON.stringify({ ...KM_SENT, registeredName: 'KM Other Sdn. Bhd.', oldSsmNumber: null }),
    'km-same-old-ssm.json': JSON.stringify({ ...KM_SENT, registeredName: 'KM Other Sdn. Bhd.', ssmNumber: '202601000126' }),
    'km-second-legal-entity.json': JSON.stringify({ ...KM_SENT, registeredName: 'KM Second Sdn. Bhd.', ssmNumber: '202601000125', oldSsmNumber: null }),
    'km-individual-tin.json': JSON.stringify({ ...KM_SENT, ssmNumber: '202601000124', oldSsmNumber: null, tin: 'IG10000000000' }),
  },
  steps: onClock('2026-12-08T10:00:00+08:00', [
    ...trxSteps,
    { line: 'organisation set-legal-entity --from km-legal-entity.json', expect: 'accepted', events: ['legal entity set'], capture: { legalEntityId: 'events.0.payload.legalEntityId', ownerId: 'events.0.actor.staffId' } },
    { line: 'organisation show legal-entities --legal-entity-id {legalEntityId}', expect: 'rows', row: { legalEntityId: '{legalEntityId}', versions: [{ from: '2026-12-08', values: KM_LEGAL_ENTITY, contactNumberChanged: false }], setBy: '{ownerId}', setAt: '2026-12-08T02:00:00.000Z' } },
    { line: 'organisation show legal-entities --legal-entity-id {legalEntityId}', expect: 'rows', noRow: { contactNumber: '+60123450100' } },
    { line: 'organisation reveal-legal-entity-phone --legal-entity-id {legalEntityId}', expect: 'accepted', events: ['legal entity phone revealed'] },
    { line: 'organisation set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id {legalEntityId}', expect: 'accepted', events: ['outlet legal entity set'] },
    { line: 'organisation show outlets --outlet-id {outletId}', expect: 'rows', row: { outletId: '{outletId}', legalEntity: { versions: [{ from: '2026-12-08', legalEntityId: '{legalEntityId}' }], setBy: '{ownerId}', setAt: '2026-12-08T02:00:00.000Z' } } },
    { line: 'organisation set-legal-entity --legal-entity-id {legalEntityId} --from km-legal-entity-sst.json --at 2026-12-10T15:00:00+08:00', expect: 'accepted', events: ['legal entity set'] },
    { line: 'organisation show legal-entities --legal-entity-id {legalEntityId}', expect: 'rows', row: { legalEntityId: '{legalEntityId}', versions: [{ from: '2026-12-08', values: KM_LEGAL_ENTITY, contactNumberChanged: false }, { from: '2026-12-11', values: { ...KM_LEGAL_ENTITY, sst: KM_SST }, contactNumberChanged: true }], setBy: '{ownerId}', setAt: '2026-12-10T07:00:00.000Z' } },
    ...['+60123450100', '+60123450101'].flatMap((contactNumber) => [
      { contactNumber },
      { versions: [{ contactNumber }, {}] },
      { versions: [{}, { contactNumber }] },
      { versions: [{ values: { contactNumber } }, {}] },
      { versions: [{}, { values: { contactNumber } }] },
    ]).map((noRow) => ({ line: 'organisation show legal-entities --legal-entity-id {legalEntityId}', expect: 'rows' as const, noRow })),
    { line: 'organisation set-legal-entity --from km-second-legal-entity.json', expect: 'accepted', events: ['legal entity set'], capture: { secondLegalEntityId: 'events.0.payload.legalEntityId' } },
    { line: 'organisation set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id {secondLegalEntityId} --at 2026-12-10T16:00:00+08:00', expect: 'accepted', events: ['outlet legal entity set'] },
    { line: 'organisation show outlets --outlet-id {outletId}', expect: 'rows', row: { outletId: '{outletId}', legalEntity: { versions: [{ from: '2026-12-08', legalEntityId: '{legalEntityId}' }, { from: '2026-12-11', legalEntityId: '{secondLegalEntityId}' }], setBy: '{ownerId}', setAt: '2026-12-10T08:00:00.000Z' } } },
    { line: 'organisation set-legal-entity --from km-same-ssm.json', expect: { refused: 'legal entity already recorded' } },
    { line: 'organisation set-legal-entity --from km-same-old-ssm.json', expect: { refused: 'legal entity already recorded' } },
    { line: `organisation set-legal-entity --legal-entity-id ${UNKNOWN_LEGAL_ENTITY} --from km-legal-entity.json`, expect: { refused: 'unknown legal entity' } },
    { line: `organisation set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id ${UNKNOWN_LEGAL_ENTITY}`, expect: { refused: 'unknown legal entity' } },
    { line: 'organisation set-legal-entity --from km-individual-tin.json', expect: { refused: 'tin not valid' } },
    { line: 'organisation set-outlet --brand-id {brandId} --name Orchard --reporting-hour 4 --market SG', expect: 'accepted', capture: { sgOutletId: 'events.0.payload.outletId' } },
    { line: 'organisation set-outlet-legal-entity --outlet-id {sgOutletId} --legal-entity-id {legalEntityId}', expect: { refused: 'legal entity in another market' } },
  ]),
});

const KM_TEST_ENTITY = { ...KM_SENT, registeredName: 'KM Test Sdn. Bhd.', ssmNumber: '202601000131', oldSsmNumber: '1478761-A', tin: 'C1000000310' };
const KM_TEST_SST = { number: 'W10-2611-32000031', from: '2026-11-19', until: null };
const KM_TEST_CHANGED = { ...KM_TEST_ENTITY, registeredName: 'KM Test Holdings Sdn. Bhd.', sst: KM_TEST_SST };
const on18 = (time: string) => `2026-11-18T${time}+08:00`;
const on19 = (time: string) => `2026-11-19T${time}+08:00`;

const paidAt = (draft: string, at: string) =>
  [
    { line: `${startDraft} --at ${at}`, expect: 'accepted', events: [DraftStarted.kind], capture: { [draft]: 'events.0.payload.draftId' } },
    { line: `${bill.name} ${cliName(PickBase.kind)} --draft-id {${draft}} --item-id {baseId} --station u1`, expect: 'accepted' },
    { line: `${bill.name} ${cliName(PickSpice.kind)} --draft-id {${draft}} --item-id {spiceId} --station u1`, expect: 'accepted' },
    { line: 'seam scale feed 0' },
    { line: 'seam scale feed 486' },
    { line: `${bill.name} ${cliName(WeighBowl.kind)} --draft-id {${draft}} --station u1`, expect: 'accepted' },
    { line: `${bill.name} ${cliName(ReviewOrder.kind)} --draft-id {${draft}} --station u1`, expect: 'accepted' },
    { line: `${bill.name} ${cliName(StartTenderAttempt.kind)} --draft-id {${draft}} --rail card --from service.json --station u1`, expect: 'accepted', events: [PaymentAttempted.kind] },
  ] as const;

const issuedStep = (draft: string, receiptNumber: string, snapshot: Readonly<Record<string, unknown>>) =>
  ({ line: `${bill.name} show ${issuedReceipts.name} --station u1`, expect: 'rows', row: { receiptNumber, bill: { draftId: `{${draft}}` }, snapshot } }) as const;

const reprintStep = (billId: string, asked: string) =>
  ({ line: `${bill.name} ${cliName(ReprintReceipt.kind)} --bill-id {${billId}} --station u1 --as staff`, expect: 'accepted', events: [ReceiptReprintAsked.kind], capture: { [asked]: 'events.0.eventId' } }) as const;

export const legalEntityOnBill = recipe("a bill keeps its company's name, SSM number, TIN and SST number as they stood when it was issued, and its receipt prints them from that copy", {
  journey: 'organisation.legal-entity-on-bill',
  intent:
    "At KM Test, the demo shop's test outlet, the owner records its legal entity, KM Test Sdn. Bhd., at 09:00 on 18 November, not registered for SST, and KM Test trades under it from that day. Kiosk u1 bills an order at 12:05: the bill holds the legal entity's name, SSM number in both forms and TIN, with no SST number. At 15:00 the owner renames it KM Test Holdings Sdn. Bhd. and registers it for SST from 19 November: the change applies from KM Test's next business day, so u1's next bill at 16:00 that day is still issued under the first. On the 19th u1's bill holds the new name and the SST number. A staff member then reprints both receipts: the first day's prints the first name and no SST number, from the bill's own copy, and the 19th's the new name and its SST number.",
  files: {
    ...sampleItemFiles,
    'service.json': JSON.stringify({ service: { buzzer: 12, clips: [31], dining: 'dine in' } }),
    'km-test-entity.json': JSON.stringify(KM_TEST_ENTITY),
    'km-test-changed.json': JSON.stringify(KM_TEST_CHANGED),
  },
  steps: onClock(on18('09:00:00'), [
    ...demoShopSteps(on18('09:00:00')),
    ...sampleMenuSteps,
    { line: 'organisation set-legal-entity --from km-test-entity.json', expect: 'accepted', events: ['legal entity set'], capture: { legalEntityId: 'events.0.payload.legalEntityId' } },
    { line: 'organisation set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id {legalEntityId}', expect: 'accepted', events: ['outlet legal entity set'] },
    { line: 'seam card-terminal arm approve' },
    ...paidAt('firstDraft', on18('12:05:00')),
    issuedStep('firstDraft', 'A-20261118-0001', { legalEntityId: '{legalEntityId}', legalEntityName: 'KM Test Sdn. Bhd.', ssmNumber: '202601000131', oldSsmNumber: '1478761-A', tin: 'C1000000310', sstRegistration: null, outletId: '{outletId}', brandId: '{brandId}' }),
    { line: `${bill.name} show ${issuedReceipts.name} --station u1`, expect: 'rows', capture: { firstBill: 'rows.0.billId' } },
    { line: `organisation set-legal-entity --legal-entity-id {legalEntityId} --from km-test-changed.json --at ${on18('15:00:00')}`, expect: 'accepted', events: ['legal entity set'] },
    { line: 'organisation show legal-entities --legal-entity-id {legalEntityId}', expect: 'rows', row: { versions: [{ from: '2026-11-18' }, { from: '2026-11-19', values: { registeredName: 'KM Test Holdings Sdn. Bhd.', sst: KM_TEST_SST } }] } },
    ...paidAt('laterDraft', on18('16:00:00')),
    issuedStep('laterDraft', 'A-20261118-0002', { legalEntityName: 'KM Test Sdn. Bhd.', sstRegistration: null }),
    ...paidAt('nextDayDraft', on19('12:05:00')),
    issuedStep('nextDayDraft', 'A-20261119-0001', { legalEntityId: '{legalEntityId}', legalEntityName: 'KM Test Holdings Sdn. Bhd.', ssmNumber: '202601000131', oldSsmNumber: '1478761-A', tin: 'C1000000310', sstRegistration: 'W10-2611-32000031' }),
    { line: `${bill.name} show ${issuedReceipts.name} --station u1`, expect: 'rows', capture: { nextDayBill: 'rows.2.billId' } },
    issuedStep('firstDraft', 'A-20261118-0001', { legalEntityName: 'KM Test Sdn. Bhd.', sstRegistration: null }),
    reprintStep('firstBill', 'firstCopy'),
    {
      line: 'seam printer inbox --key {firstCopy}',
      printed: {
        kind: 'receipt',
        lines: [
          { kind: 'text', text: 'COPY' },
          { kind: 'text', text: 'KM Test Sdn. Bhd.' },
          { kind: 'pair', left: 'SSM No.', right: '202601000131 (1478761-A)' },
          { kind: 'pair', left: 'TIN', right: 'C1000000310' },
          { kind: 'pair', left: 'Receipt no.', right: 'A-20261118-0001' },
        ],
      },
    },
    reprintStep('nextDayBill', 'nextDayCopy'),
    {
      line: 'seam printer inbox --key {nextDayCopy}',
      printed: {
        kind: 'receipt',
        lines: [
          { kind: 'text', text: 'COPY' },
          { kind: 'text', text: 'KM Test Holdings Sdn. Bhd.' },
          { kind: 'pair', left: 'SSM No.', right: '202601000131 (1478761-A)' },
          { kind: 'pair', left: 'TIN', right: 'C1000000310' },
          { kind: 'pair', left: 'SST No.', right: 'W10-2611-32000031' },
          { kind: 'pair', left: 'Receipt no.', right: 'A-20261119-0001' },
        ],
      },
    },
  ]),
});
/** The step that makes `staffId` the group's operations manager, who holds every outlet with no outlet list, issued by the emulator's owner (D-086). */
export const operationsManagerStep = (staffId: string) => ({ line: `${staff.name} ${cliName(AddStaff.kind)} --staff-id ${staffId} --role operations-manager`, expect: 'accepted' as const, events: [StaffAdded.kind] });
