import { addDaysToDate, stationLoginHash, type StationId } from '@makan/contracts';
import { defineChecks, kindsOf, payloadOf, type CheckContext, type RecipeStep } from '@makan/cli/kit';
import { closings, feature, legalEntityOn, type ClosingsRow, type LegalEntityRow, type OutletRow } from '../domain/index.ts';

/** A country an outlet may name (organisation `set outlet --market`). */
type OutletMarket = NonNullable<OutletRow['market']>;

export async function anOutlet(t: CheckContext<typeof feature>, reportingHour = 4, market?: OutletMarket): Promise<string> {
  const brandId = String(payloadOf(await t.run('set brand', { name: 'Check brand' }), 'brand set')['brandId']);
  return String(payloadOf(await t.run('set outlet', { brandId, name: 'Check outlet', reportingHour, ...(market !== undefined && { market }) }), 'outlet set')['outletId']);
}

/** The country the group trades in: the one it set, else Malaysia (what marketOf reads). */
export async function groupMarket(t: CheckContext<typeof feature>): Promise<OutletMarket> {
  return (await t.show('market'))[0]?.['market'] === 'SG' ? 'SG' : 'MY';
}

/** The group's close styles as held now, with every earlier run's changes, so a check on a kept emulator asserts only its own. */
async function closingsNow(t: CheckContext<typeof feature>): Promise<ClosingsRow | undefined> {
  const [row] = await t.show('closings');
  return row === undefined ? undefined : closings.row.parse(row);
}

/**
 * Binds `stationId` by token, as a manager binds the device, at the outlet it is already at (a kept emulator,
 * an earlier run), else at `outlet()`: a station never moves between outlets (D-026 shape addendum 10.2).
 */
async function boundByToken(t: CheckContext<typeof feature>, station: { readonly stationId: string; readonly name: string; readonly role: 'cashier' | 'voucher' | 'unattended'; readonly token: string }, outlet: () => Promise<string>): Promise<{ readonly stationId: string; readonly outletId: string }> {
  const [held] = await t.show('stations', { stationId: station.stationId });
  const outletId = held === undefined ? await outlet() : String(held['outletId']);
  payloadOf(await t.run('bind station', { ...station, outletId }), 'station bound');
  return { stationId: station.stationId, outletId };
}

/** A cashier station bound at a new outlet: its id and its outlet. The outlet trades in `market` when given, else in the group's. */
export async function aCashierStation(t: CheckContext<typeof feature>, token: string, market?: OutletMarket): Promise<{ readonly stationId: string; readonly outletId: string }> {
  const stationId = `check-${token.replace(/^check-/, '').slice(0, 20).toLowerCase().replace(/[^a-z0-9-]/g, 'x')}`;
  return boundByToken(t, { stationId, name: 'Check cashier', role: 'cashier', token }, () => anOutlet(t, 4, market));
}

export const trxSteps: readonly RecipeStep[] = [
  { line: 'organisation set-brand --name KampongMala', expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: 'organisation set-outlet --brand-id {brandId} --name TRX --reporting-hour 4', expect: 'accepted', capture: { outletId: 'events.0.payload.outletId' } },
];

/** A voucher station bound at a new outlet, as a manager binds the device: its id and its outlet. */
export async function aVoucherStation(t: CheckContext<typeof feature>, token: string): Promise<{ readonly stationId: string; readonly outletId: string }> {
  const stationId = `check-v${token.slice(-12).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
  return boundByToken(t, { stationId, name: 'Check entrance', role: 'voucher', token }, () => anOutlet(t));
}

/** A new outlet and a kiosk (an unattended station) bound to it with `token`: what a kiosk's station login reaches the cloud as. */
export async function aKiosk(t: CheckContext<typeof feature>, token: string): Promise<{ readonly stationId: string; readonly outletId: string }> {
  const stationId = `check-k${token.slice(-12).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
  return boundByToken(t, { stationId, name: 'Check kiosk', role: 'unattended', token }, () => anOutlet(t));
}

/** The TRX outlet and its entrance voucher station, bound with `token`, as station `trx-entrance`. */
export const trxEntranceSteps = (token: string): readonly RecipeStep[] => [
  ...trxSteps,
  { line: `organisation bind-station --station-id trx-entrance --outlet-id {outletId} --name Entrance --role voucher --token ${token}`, expect: 'accepted' },
];

/**
 * An unattended station (a kiosk) bound as a manager binds the device: its id and its outlet. At a new outlet, or at
 * `outletId` when given, so a check can stand two kiosks in one outlet.
 */
export async function anUnattendedStation(t: CheckContext<typeof feature>, token: string, outletId?: string): Promise<{ readonly stationId: string; readonly outletId: string }> {
  const stationId = `check-u${token.slice(-12).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
  const station = { stationId, name: 'Check kiosk', role: 'unattended' as const, token };
  if (outletId === undefined) return boundByToken(t, station, () => anOutlet(t));
  payloadOf(await t.run('bind station', { ...station, outletId }), 'station bound');
  return { stationId, outletId };
}

/** The TRX outlet and its unattended stations, one per token, as stations `trx-kiosk-1`, `trx-kiosk-2` and so on. */
export const trxKioskSteps = (tokens: readonly string[]): readonly RecipeStep[] => [
  ...trxSteps,
  ...tokens.map((token, at): RecipeStep => ({ line: `organisation bind-station --station-id trx-kiosk-${String(at + 1)} --outlet-id {outletId} --name "Kiosk ${String(at + 1)}" --role unattended --token ${token}`, expect: 'accepted' })),
];

/** The KampongMala brand and its TRX outlet made with the id `outletId` (its command id, as a new outlet takes it), so a recipe's file can name it; the brand captured as `brandId`. */
export const trxAtSteps = (outletId: string): readonly RecipeStep[] => [
  { line: 'organisation set-brand --name KampongMala', expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: `organisation set-outlet --command-id ${outletId} --brand-id {brandId} --name TRX --reporting-hour 4`, expect: 'accepted' },
];

/** After `trxAtSteps`: Orchard, a second outlet of the brand, with the id `outletId`. */
export const orchardAtSteps = (outletId: string): readonly RecipeStep[] => [{ line: `organisation set-outlet --command-id ${outletId} --brand-id {brandId} --name Orchard --reporting-hour 4`, expect: 'accepted' }];

/** After `trxAtSteps`: KM Test, a test outlet of the brand, with the id `outletId`. */
export const kmTestAtSteps = (outletId: string): readonly RecipeStep[] => [{ line: `organisation set-outlet --command-id ${outletId} --brand-id {brandId} --name "KM Test" --reporting-hour 4 --trading test`, expect: 'accepted' }];

/** After `kmTestCashierSteps`: KM Test's entrance voucher station, bound with `token`, as `km-test-entrance`. */
export const kmTestEntranceSteps = (token: string): readonly RecipeStep[] => [{ line: `organisation bind-station --station-id km-test-entrance --outlet-id {testOutletId} --name Entrance --role voucher --token ${token}`, expect: 'accepted' }];

/** The token of the TRX front cashier the recipes bind (`trxCashierSteps`). */
export const TRX_CASHIER = 'trx-front-cashier-token-0000000000000';

/** The TRX outlet and its front cashier station, bound with `TRX_CASHIER`: what a recipe at the counter starts from. */
export const trxCashierSteps: readonly RecipeStep[] = [
  ...trxSteps,
  { line: `organisation bind-station --station-id trx-front --outlet-id {outletId} --name "Front cashier" --role cashier --token ${TRX_CASHIER}`, expect: 'accepted' },
];

/** The token of the Orchard front cashier the recipes bind (`orchardCashierSteps`). */
export const ORCHARD_CASHIER = 'orchard-front-cashier-token-0000000000';

/** After `trxSteps`: Orchard, an outlet of the same brand in Singapore, and its front cashier bound with `ORCHARD_CASHIER`, captured as `orchardId`. */
export const orchardCashierSteps: readonly RecipeStep[] = [
  { line: 'organisation set-outlet --brand-id {brandId} --name Orchard --reporting-hour 4 --market SG', events: ['outlet set'], capture: { orchardId: 'events.0.payload.outletId' } },
  { line: `organisation bind-station --station-id orchard-front --outlet-id {orchardId} --name "Front cashier" --role cashier --token ${ORCHARD_CASHIER}`, expect: 'accepted' },
];

/** The token of KM Test's front cashier the recipes bind (`kmTestCashierSteps`). */
export const KM_TEST_CASHIER = 'km-test-front-cashier-token-00000000';

/** After `trxSteps`: KM Test, a test outlet of the same brand, and its front cashier bound with `KM_TEST_CASHIER`, captured as `testOutletId`. */
export const kmTestCashierSteps: readonly RecipeStep[] = [
  { line: 'organisation set-outlet --brand-id {brandId} --name "KM Test" --reporting-hour 4 --trading test', events: ['outlet set'], capture: { testOutletId: 'events.0.payload.outletId' } },
  { line: `organisation bind-station --station-id km-test-front --outlet-id {testOutletId} --name "Front cashier" --role cashier --token ${KM_TEST_CASHIER}`, expect: 'accepted' },
];

export const outletChecks = defineChecks(feature, (check) => [
  check("the owner records a legal entity once per SSM number and the one an outlet trades under; its contact number stays out of the log; setting what is held records nothing, a change keeps what it replaces, and an individual's TIN, an unknown legal entity and an outlet of another market are refused", { writes: true }, async (t) => {
    const ssmNumber = `202601${String(1 + (Number(t.freshPhone().slice(-6)) % 999_999)).padStart(6, '0')}`;
    const logged = { registeredName: 'Check Sdn. Bhd.', ssmNumber, oldSsmNumber: null, tin: 'C1000000000', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14' as const, country: 'MY' as const } };
    const details = { ...logged, contactNumber: '+60123450100' };
    const first = payloadOf(await t.run('set legal entity', details), 'legal entity set');
    t.expect(first).toMatchObject({ ...logged, contactNumberChanged: false });
    t.expect('contactNumber' in first).toBe(false);
    const legalEntityId = String(first['legalEntityId']);
    t.expect(kindsOf(await t.run('set legal entity', { ...details, legalEntityId }))).toEqual([]);
    t.expect(await t.run('set legal entity', { ...details, registeredName: 'Check Other Sdn. Bhd.' })).toBeRefused('legal entity already recorded');
    t.expect(await t.run('set legal entity', { ...details, ssmNumber: `20270${ssmNumber.slice(5)}`, tin: 'IG10000000000' })).toBeRefused('tin not valid');
    t.expect(kindsOf(await t.run('reveal legal entity phone', { legalEntityId }))).toEqual(['legal entity phone revealed']);
    t.expect(await t.run('set legal entity', { ...details, legalEntityId: '01a20000-0000-7000-8000-0000000e0e99' })).toBeRefused('unknown legal entity');
    const holders = ((await t.show('ssm-number-holders'))[0]?.['holders'] ?? []) as readonly Record<string, unknown>[];
    t.expect(holders.find((holder) => holder['legalEntityId'] === legalEntityId)).toMatchObject({ versions: [{ ssmNumber, oldSsmNumber: null }] });

    const outletId = await anOutlet(t, 0, 'MY');
    t.expect(payloadOf(await t.run('set outlet legal entity', { outletId, legalEntityId }), 'outlet legal entity set')).toMatchObject({ outletId, legalEntityId });
    t.expect(kindsOf(await t.run('set outlet legal entity', { outletId, legalEntityId }))).toEqual([]);
    t.expect((await t.show('outlets', { outletId }))[0]).toMatchObject({ legalEntity: { versions: [{ legalEntityId }] } });
    const dated = ((await t.show('outlet-legal-entities'))[0]?.['outlets'] ?? []) as readonly Record<string, unknown>[];
    t.expect(dated.find((outlet) => outlet['outletId'] === outletId)).toMatchObject({ reportingHour: 0, versions: [{ legalEntityId }] });
    const sst = { number: 'W10-2701-32000001', from: '2027-01-01', until: null };
    const changed = payloadOf(await t.run('set legal entity', { ...details, legalEntityId, sst }), 'legal entity set');
    t.expect(changed).toMatchObject({ legalEntityId, sst });
    const rows = (await t.show('legal-entities', { legalEntityId })) as unknown as readonly LegalEntityRow[];
    const outlet = ((await t.show('outlets', { outletId }))[0] as unknown as OutletRow | undefined)?.legalEntity?.versions ?? [];
    const from = String(changed['from']);
    t.expect(legalEntityOn(outlet, rows, from)?.version.values).toMatchObject({ sst });
    t.expect(legalEntityOn(outlet, rows, addDaysToDate(from, -1))?.version.values).toMatchObject({ ...logged, sst: null });
    t.expect(await t.run('set outlet legal entity', { outletId, legalEntityId: '01a20000-0000-7000-8000-0000000e0e99' })).toBeRefused('unknown legal entity');
    t.expect(await t.run('set outlet legal entity', { outletId: await anOutlet(t, 4, 'SG'), legalEntityId })).toBeRefused('legal entity in another market');
    const trx = (await t.show('outlets', { outletId }))[0];
    t.expect(await t.run('set outlet', { outletId, brandId: String(trx?.['brandId']), name: String(trx?.['name']), reportingHour: 0, market: 'SG' })).toBeRefused('market already set');
  }),

  check("a single media slot shows the picture an owner points it at, to anyone, and none once cleared; pointing it again at the same records nothing; a slot that is not single is invalid", { writes: true }, async (t) => {
    const slot = { feature: 'organisation', slot: 'site-logo' };
    const mediaId = '01a10000-0000-7000-8000-000000000c01.png';
    const before = (await t.show('media-slots')).find((row) => row['feature'] === slot.feature && row['slot'] === slot.slot)?.['mediaId'] ?? null;
    if (before === mediaId) t.expect(kindsOf(await t.run('set media slot', { ...slot, mediaId: null }))).toEqual(['media slot set']);
    t.expect(payloadOf(await t.run('set media slot', { ...slot, mediaId }), 'media slot set')).toMatchObject({ ...slot, after: mediaId });
    t.expect(kindsOf(await t.run('set media slot', { ...slot, mediaId }))).toEqual([]);
    t.expect((await t.show('media-slots')).find((row) => row['feature'] === slot.feature && row['slot'] === slot.slot)).toMatchObject({ ...slot, mediaId });
    t.expect(payloadOf(await t.run('set media slot', { ...slot, mediaId: null }), 'media slot set')).toMatchObject({ before: mediaId, after: null });
    t.expect((await t.show('media-slots')).find((row) => row['feature'] === slot.feature && row['slot'] === slot.slot)).toMatchObject({ mediaId: null });
    t.expect((await t.run('set media slot', { feature: 'organisation', slot: 'brand-logo', mediaId })).outcome).toBe('invalid');
  }),

  check('a group that has a brand trades in the market it has, Malaysia when it set none, and cannot move to another; asking for the same one records nothing', { writes: true }, async (t) => {
    await anOutlet(t);
    t.expect((await t.show('market-in-use')).length).toBe(1);
    t.expect(await t.show('market')).toEqual([]);
    t.expect(await t.run('set market', { market: 'SG' })).toBeRefused('market already in use');
    t.expect(kindsOf(await t.run('set market', { market: 'MY' }))).toEqual([]);
    t.expect(await t.show('market')).toEqual([]);
  }),

  check("an outlet may trade in another country than the group's, named once: changing its name keeps it, moving it is refused", { writes: true }, async (t) => {
    const group = await groupMarket(t);
    const abroad = group === 'SG' ? 'MY' : 'SG';
    const brandId = String(payloadOf(await t.run('set brand', { name: 'Check brand' }), 'brand set')['brandId']);
    const outletId = String(payloadOf(await t.run('set outlet', { brandId, name: 'Check abroad', reportingHour: 4, market: abroad }), 'outlet set')['outletId']);
    t.expect((await t.show('outlets', { outletId }))[0]).toMatchObject({ market: abroad });
    t.expect(payloadOf(await t.run('set outlet', { outletId, brandId, name: 'Check abroad renamed', reportingHour: 4 }), 'outlet set')).toMatchObject({ outletId, market: abroad });
    t.expect(await t.run('set outlet', { outletId, brandId, name: 'Check abroad', reportingHour: 4, market: group })).toBeRefused('market already set');
  }),

  check('a brand and an outlet of it, with the reporting hour that closes its business day; an outlet of no brand is refused', { writes: true }, async (t) => {
    const brandId = String(payloadOf(await t.run('set brand', { name: 'Check brand' }), 'brand set')['brandId']);
    t.expect((await t.show('brands', { brandId }))[0]).toMatchObject({ name: 'Check brand' });
    const now = (new Date().getUTCHours() + 8) % 24;
    const [hour, later] = now <= 20 ? [now + 2, now + 3] : [1, 2];
    const outletId = String(payloadOf(await t.run('set outlet', { brandId, name: 'Check outlet', reportingHour: hour }), 'outlet set')['outletId']);
    t.expect((await t.show('outlets', { outletId }))[0]).toMatchObject({ brandId, reportingHour: hour });
    t.expect(payloadOf(await t.run('set outlet', { outletId, brandId, name: 'Check outlet', reportingHour: later }), 'outlet set')).toMatchObject({ outletId, reportingHour: later });
    t.expect(await t.run('set outlet', { brandId: outletId, name: 'Nowhere', reportingHour: 4 })).toBeRefused('unknown brand');
  }),

  check("the group's close style and an outlet's own, each change kept with when it was made; setting the same again records nothing; an outlet that does not exist is refused", { writes: true }, async (t) => {
    const outletId = await anOutlet(t);
    const held = await closingsNow(t);
    const closeStyle = held?.group.at(-1)?.closeStyle === 'fixed' ? 'flexible' : 'fixed';
    t.expect(kindsOf(await t.run('set group closing', { closeStyle }))).toEqual(['group closing set']);
    t.expect(kindsOf(await t.run('set group closing', { closeStyle }))).toEqual([]);
    t.expect(kindsOf(await t.run('set outlet closing', { outletId, closeStyle: 'flexible' }))).toEqual(['outlet closing set']);
    t.expect(kindsOf(await t.run('set outlet closing', { outletId, closeStyle: 'group' }))).toEqual(['outlet closing set']);
    t.expect(await t.run('set outlet closing', { outletId: '0192a1b2-0000-7000-8000-00000000dead', closeStyle: 'fixed' })).toBeRefused('unknown outlet');
    const styles = await closingsNow(t);
    t.expect(styles?.group.slice(held?.group.length ?? 0)).toMatchObject([{ closeStyle }]);
    t.expect(styles?.outlets.filter((outlet) => outlet.outletId === outletId)).toMatchObject([{ outletId, changes: [{ closeStyle: 'flexible' }, { closeStyle: 'group' }] }]);
    if (closeStyle === 'fixed') t.expect(kindsOf(await t.run('set group closing', { closeStyle: 'flexible' }))).toEqual(['group closing set']);
  }),

  check("the group's name and logo, and a brand's mark and logo: the group's public face, which the sign-up and member pages carry; renaming keeps the logo, only removing it clears it", { writes: true }, async (t) => {
    const group = 'https://example.com/group.png';
    t.expect(kindsOf(await t.run('name group', { name: 'Check group', logoUrl: group }))).toEqual(['group named']);
    t.expect(await t.show('group-name')).toMatchObject([{ name: 'Check group', logoUrl: group }]);
    t.expect(payloadOf(await t.run('name group', { name: 'Check group renamed' }), 'group named')).toMatchObject({ name: 'Check group renamed', logoUrl: group });
    t.expect(await t.show('group-name')).toMatchObject([{ name: 'Check group renamed', logoUrl: group }]);
    t.expect('logoUrl' in payloadOf(await t.run('name group', { name: 'Check group', removeLogo: true }), 'group named')).toBe(false);
    t.expect((await t.show('group-name')).map((row) => 'logoUrl' in row)).toEqual([false]);
    t.expect(await t.run('name group', { name: 'Check group', logoUrl: group, removeLogo: true })).toBeRefused('logo given and removed');

    const brand = 'https://example.com/cm.png';
    const brandId = String(payloadOf(await t.run('set brand', { name: 'Check Mala', mark: 'CM', logoUrl: brand }), 'brand set')['brandId']);
    t.expect(await t.show('brands', { brandId })).toMatchObject([{ name: 'Check Mala', mark: 'CM', logoUrl: brand }]);
    t.expect(payloadOf(await t.run('set brand', { brandId, name: 'Check Mala renamed', mark: 'CM' }), 'brand set')).toMatchObject({ name: 'Check Mala renamed', logoUrl: brand });
    t.expect(await t.show('brands', { brandId })).toMatchObject([{ name: 'Check Mala renamed', logoUrl: brand }]);
    t.expect('logoUrl' in payloadOf(await t.run('set brand', { brandId, name: 'Check Mala', mark: 'CM', removeLogo: true }), 'brand set')).toBe(false);
    t.expect((await t.show('brands', { brandId })).map((row) => 'logoUrl' in row)).toEqual([false]);
    t.expect(await t.run('set brand', { brandId, name: 'Check Mala', logoUrl: brand, removeLogo: true })).toBeRefused('logo given and removed');
  }),

  check("a brand keeps its mark and its square logo when a set leaves them out; only removing the square logo clears it", { writes: true }, async (t) => {
    const square = 'https://example.com/cm-square.png';
    const brandId = String(payloadOf(await t.run('set brand', { name: 'Square Mala', mark: 'SM', squareLogoUrl: square }), 'brand set')['brandId']);
    t.expect(await t.show('brands', { brandId })).toMatchObject([{ name: 'Square Mala', mark: 'SM', squareLogoUrl: square }]);
    t.expect(payloadOf(await t.run('set brand', { brandId, name: 'Square Mala renamed' }), 'brand set')).toMatchObject({ name: 'Square Mala renamed', mark: 'SM', squareLogoUrl: square });
    t.expect(await t.show('brands', { brandId })).toMatchObject([{ name: 'Square Mala renamed', mark: 'SM', squareLogoUrl: square }]);
    t.expect(payloadOf(await t.run('set brand', { brandId, name: 'Square Mala', mark: 'SQ' }), 'brand set')).toMatchObject({ mark: 'SQ', squareLogoUrl: square });
    t.expect('squareLogoUrl' in payloadOf(await t.run('set brand', { brandId, name: 'Square Mala', removeSquareLogo: true }), 'brand set')).toBe(false);
    t.expect(await t.show('brands', { brandId })).toMatchObject([{ name: 'Square Mala', mark: 'SQ' }]);
    t.expect((await t.show('brands', { brandId })).map((row) => 'squareLogoUrl' in row)).toEqual([false]);
    t.expect(await t.run('set brand', { brandId, name: 'Square Mala', squareLogoUrl: square, removeSquareLogo: true })).toBeRefused('square logo given and removed');
  }),

  check("the group keeps its square logo when a rename leaves it out; only removing it clears it", { writes: true }, async (t) => {
    const square = 'https://example.com/group-square.png';
    t.expect(payloadOf(await t.run('name group', { name: 'Square group', squareLogoUrl: square }), 'group named')).toMatchObject({ name: 'Square group', squareLogoUrl: square });
    t.expect(await t.show('group-name')).toMatchObject([{ name: 'Square group', squareLogoUrl: square }]);
    t.expect(payloadOf(await t.run('name group', { name: 'Square group renamed' }), 'group named')).toMatchObject({ name: 'Square group renamed', squareLogoUrl: square });
    t.expect(await t.run('name group', { name: 'Square group', squareLogoUrl: square, removeSquareLogo: true })).toBeRefused('square logo given and removed');
    t.expect('squareLogoUrl' in payloadOf(await t.run('name group', { name: 'Square group', removeSquareLogo: true }), 'group named')).toBe(false);
    t.expect((await t.show('group-name')).map((row) => 'squareLogoUrl' in row)).toEqual([false]);
  }),

  check("the group keeps its header photo when a rename leaves it out; only removing it clears it", { writes: true }, async (t) => {
    const photo = 'https://example.com/group-header.jpg';
    t.expect(payloadOf(await t.run('name group', { name: 'Photo group', headerPhotoUrl: photo }), 'group named')).toMatchObject({ name: 'Photo group', headerPhotoUrl: photo });
    t.expect(await t.show('group-name')).toMatchObject([{ name: 'Photo group', headerPhotoUrl: photo }]);
    t.expect(payloadOf(await t.run('name group', { name: 'Photo group renamed' }), 'group named')).toMatchObject({ name: 'Photo group renamed', headerPhotoUrl: photo });
    t.expect(await t.run('name group', { name: 'Photo group', headerPhotoUrl: photo, removeHeaderPhoto: true })).toBeRefused('header photo given and removed');
    t.expect('headerPhotoUrl' in payloadOf(await t.run('name group', { name: 'Photo group', removeHeaderPhoto: true }), 'group named')).toBe(false);
    t.expect((await t.show('group-name')).map((row) => 'headerPhotoUrl' in row)).toEqual([false]);
  }),

  check("the group's registration, which the privacy notice names, stands until it is given again: a rename that leaves it out keeps it", { writes: true }, async (t) => {
    const registration = { legalName: 'Check Mala Sdn. Bhd.', number: '202601000001', address: 'Lot 1, Jalan Contoh, 50000 Kuala Lumpur' };
    t.expect(payloadOf(await t.run('name group', { name: 'Registered group', registration }), 'group named')).toMatchObject({ name: 'Registered group', registration });
    t.expect(await t.show('group-name')).toMatchObject([{ name: 'Registered group', registration }]);
    t.expect(payloadOf(await t.run('name group', { name: 'Registered group renamed' }), 'group named')).toMatchObject({ name: 'Registered group renamed', registration });
    const moved = { ...registration, address: 'Lot 2, Jalan Contoh, 50000 Kuala Lumpur' };
    t.expect(payloadOf(await t.run('name group', { name: 'Registered group', registration: moved }), 'group named')).toMatchObject({ registration: moved });
    t.expect(await t.show('group-name')).toMatchObject([{ registration: moved }]);
  }),

  check('a device bound to an outlet reads its own station through its token; binding it again replaces the token, and an outlet that does not exist is refused', { writes: true }, async (t) => {
    const outletId = await anOutlet(t);
    // A station of this run's outlet: a station never moves between outlets, and an emulator keeps what earlier runs bound.
    const front = `check-front-${outletId.slice(-8)}`;
    const first = 'check-station-token-first-000000000000';
    t.expect(payloadOf(await t.run('bind station', { stationId: front, outletId, name: 'Front cashier', role: 'cashier', token: first }), 'station bound')).toMatchObject({ stationId: front, outletId, role: 'cashier' });
    t.expect(await t.show('stations', {}, { station: first, actor: { kind: 'customer' } })).toMatchObject([{ stationId: front, outletId, name: 'Front cashier' }]);
    t.expect((await t.show('stations', { stationId: front }))[0]).toMatchObject({ role: 'cashier' });
    await t.run('bind station', { stationId: front, outletId, name: 'Front cashier', role: 'voucher', token: 'check-station-token-second-00000000000' });
    t.expect((await t.show('stations', { stationId: front }))[0]).toMatchObject({ role: 'voucher' });
    t.expect(await t.run('bind station', { stationId: 'check-nowhere', outletId: '0192a1b2-0000-7000-8000-00000000dead', name: 'Nowhere', role: 'cashier', token: first })).toBeRefused('unknown outlet');
  }),

  check("the command center sets a kiosk with its receipt letters, and each scan of a device's QR binds it at the next series; another station of the outlet is refused the same letters, and a station not set cannot be scanned", { writes: true }, async (t) => {
    const outletId = await anOutlet(t);
    // A new outlet each run, its own stations and its own QRs: an emulator keeps what earlier runs bound.
    const run = outletId.slice(-8);
    const kioskA = `check-a-${run}`;
    const kioskB = `check-b-${run}`;
    const first = `${run}c1a1`.repeat(6).slice(0, 64);
    const second = `${run}c2a2`.repeat(6).slice(0, 64);
    t.expect(await t.run('bind station', { stationId: kioskA, outletId, claimHash: first })).toBeRefused('station not set');
    payloadOf(await t.run('set station', { stationId: kioskA, outletId, name: 'Kiosk A', role: 'unattended', stationCode: 'A' }), 'station set');
    t.expect((await t.show('stations', { stationId: kioskA }))[0]).toMatchObject({ stationCode: 'A', series: null, boundAt: null });
    t.expect(await t.show('station-codes', { outletId })).toMatchObject([{ outletId, codes: [{ stationCode: 'A', stationId: kioskA }] }]);
    t.expect(await t.run('set station', { stationId: kioskB, outletId, name: 'Kiosk B', role: 'unattended', stationCode: 'A' })).toBeRefused('station code taken');
    t.expect(payloadOf(await t.run('bind station', { stationId: kioskA, outletId, claimHash: first }), 'station bound')).toMatchObject({ name: 'Kiosk A', role: 'unattended', stationCode: 'A', claimHash: first, series: 1, previous: null, legacyTokenHash: null });
    payloadOf(await t.run('set station', { stationId: kioskB, outletId, name: 'Kiosk B', role: 'unattended', stationCode: 'B' }), 'station set');
    t.expect(await t.run('bind station', { stationId: kioskB, outletId, claimHash: first })).toBeRefused('pairing QR already used');
    t.expect(payloadOf(await t.run('bind station', { stationId: kioskA, outletId, claimHash: second }), 'station bound')).toMatchObject({ series: 2, previous: { series: 1, loginHash: null } });
    t.expect((await t.show('stations', { stationId: kioskA }))[0]).toMatchObject({ series: 2, stationCode: 'A', loginHash: null, uploadOnly: [] });
    // The device takes series 2 with the login it made, signs in with it, and keeps it through a rename; an unbind cuts it at once, and a second unbind records nothing.
    const login = `check-kiosk-login-${run}-000000000000`;
    payloadOf(await t.run('take series', { stationId: kioskA, series: 2, loginHash: stationLoginHash(login) }, { kind: 'system', process: 'station-claim' }), 'series taken');
    payloadOf(await t.run('rename station', { stationId: kioskA, outletId, name: 'Front kiosk' }), 'station renamed');
    t.expect(await t.show('stations', {}, { station: login, actor: { kind: 'customer' } })).toMatchObject([{ stationId: kioskA, name: 'Front kiosk', series: 2 }]);
    const unbind = { stationId: kioskA, outletId, reason: 'The kiosk was stolen overnight' };
    t.expect(payloadOf(await t.run('unbind station', unbind), 'station unbound')).toMatchObject({ stationId: kioskA, series: 2 });
    t.expect((await t.show('stations', { stationId: kioskA }))[0]).toMatchObject({ series: 2, stationCode: 'A', loginHash: null, uploadOnly: [] });
    t.expect(kindsOf(await t.run('unbind station', unbind))).toEqual([]);
    t.expect(await t.show('station-logins', { stationId: kioskA })).toEqual([{ loginHash: stationLoginHash(login), form: 'login', stationId: kioskA, outletId, series: 2 }]);
  }),

  check("the ingest route keeps a kiosk's append that does not fit aside once, with its money; a fourth in one business day holds the stream back, until the owner resumes it with a reason", { writes: true }, async (t) => {
    const outletId = await anOutlet(t);
    // A new outlet each run, its own kiosk and stream: an emulator keeps what earlier runs kept aside.
    const run = outletId.slice(-8);
    const kiosk = `check-k-${run}`;
    const stream = `${kiosk}@1`;
    payloadOf(await t.run('set station', { stationId: kiosk, outletId, name: 'Kiosk', role: 'unattended', stationCode: 'K' }), 'station set');
    payloadOf(await t.run('bind station', { stationId: kiosk, outletId, claimHash: `${run}ca5e`.repeat(6).slice(0, 64) }), 'station bound');
    const ingest = { kind: 'system', process: 'station ingest' } as const;
    const eventId = (sequence: number) => `0192a1b2-0000-7000-8000-${run}000${String(sequence)}`;
    const keep = (sequence: number, on = stream) => t.run('keep stream events aside', { stream: on, fromSequence: sequence, throughSequence: sequence, eventIds: [eventId(sequence)], why: 'does not fit', money: { sen: 1250, currency: 'MYR' }, soldOn: null }, ingest);
    t.expect(kindsOf(await keep(1))).toEqual(['stream events kept aside']);
    t.expect(kindsOf(await keep(1))).toEqual([]);
    t.expect(await t.show('kept-aside-events', { stream })).toMatchObject([{ stationId: kiosk, fromSequence: 1, throughSequence: 1, eventIds: [eventId(1)], why: 'does not fit', money: { sen: 1250, currency: 'MYR' }, soldOn: null }]);
    t.expect(kindsOf(await keep(2))).toEqual(['stream events kept aside']);
    t.expect(kindsOf(await keep(3))).toEqual(['stream events kept aside']);
    t.expect(kindsOf(await keep(4))).toEqual(['stream held back']);
    t.expect(await t.show('held-streams', { stationId: kiosk })).toMatchObject([{ stream, held: true, keptAsideToday: 3 }]);
    t.expect(await t.run('resume held stream', { stream, reason: 'fixed' })).toBeRefused('reason missing');
    t.expect(kindsOf(await t.run('resume held stream', { stream, reason: 'The outlet stamp is fixed in the app' }))).toEqual(['held stream resumed']);
    t.expect(await t.run('resume held stream', { stream, reason: 'The outlet stamp is fixed in the app' })).toBeRefused('not held back');
    t.expect(kindsOf(await keep(4))).toEqual(['stream events kept aside']);
    t.expect(await keep(1, 'never-bound@1')).toBeRefused('unknown station');
  }),

  check("a station the group never bound is refused by every command about its login, its name or its unbinding, the start of a series is the station's own", { writes: true }, async (t) => {
    const unknown = { outcome: 'refused', refusal: 'unknown station' };
    const claimRoute = { kind: 'system', process: 'station-claim' } as const;
    t.expect(await t.run('rename station', { stationId: 'never-bound', outletId: '0192a1b2-0000-7000-8000-00000000dead', name: 'Nowhere' })).toMatchObject(unknown);
    t.expect(await t.run('unbind station', { stationId: 'never-bound', outletId: '0192a1b2-0000-7000-8000-00000000dead', reason: 'The kiosk was stolen overnight' })).toMatchObject(unknown);
    t.expect(await t.run('take series', { stationId: 'never-bound', series: 1, loginHash: 'c0ffee00'.repeat(8) }, claimRoute)).toMatchObject(unknown);
    t.expect(await t.run('start series', { previous: { series: 1, head: 0 } }, { kind: 'device', stationId: 'never-bound' as StationId })).toEqual({ outcome: 'refused', refusal: 'decided at the station' });
  }),

  check("a host of the group's own domain, held once added and kept as removed once removed; removing one it does not hold is refused; only our ops add or remove one, a manager is not allowed", { writes: true }, async (t) => {
    const host = 'check.makan.example';
    const ops = { kind: 'system', process: 'ops' } as const;
    t.expect(await t.run('add host', { host })).toMatchObject({ outcome: 'not allowed' });
    await t.run('add host', { host }, ops);
    t.expect(await t.show('hosts', { host })).toMatchObject([{ host, removedAt: null }]);
    t.expect(kindsOf(await t.run('remove host', { host }, ops))).toEqual(['host removed']);
    t.expect(typeof (await t.show('hosts', { host }))[0]?.removedAt).toEqual('string');
    t.expect(await t.run('remove host', { host }, ops)).toBeRefused('unknown host');
  }),

  check("which parts of Makan the group runs: our ops set it, the edition row shows it, setting the same again records nothing, and a manager is not allowed", { writes: true }, async (t) => {
    const ops = { kind: 'system', process: 'ops' } as const;
    t.expect(await t.run('set edition', { edition: 'WMS alone' })).toMatchObject({ outcome: 'not allowed' });
    await t.run('set edition', { edition: 'WMS alone' }, ops);
    t.expect(await t.show('edition')).toMatchObject([{ edition: 'WMS alone' }]);
    t.expect(kindsOf(await t.run('set edition', { edition: 'WMS alone' }, ops))).toEqual([]);
    t.expect(kindsOf(await t.run('set edition', { edition: 'suite' }, ops))).toEqual(['edition set']);
    t.expect(await t.show('edition')).toMatchObject([{ edition: 'suite' }]);
  }),
]);
