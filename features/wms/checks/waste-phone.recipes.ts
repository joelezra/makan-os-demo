import { stationLoginHash } from '@makan/contracts';
import { recipe, type RecipeStep } from '@makan/cli/kit';
import { feature as org } from '../../organisation/domain/index.ts';
import { files as transferFiles, setUp } from './transfer.recipes.ts';

const PHONE = 'trx-stock-phone';
const PHONE_CLAIM = 'b4'.repeat(32);
const PHONE_LOGIN = 'trx-stock-phone-login-000000000000000000';
const asPhone = `--as customer --at-station ${PHONE_LOGIN}`;
const PHOTO = '0192a1b2-0000-7000-8000-0000000f0001.jpg';
const SECOND_PHOTO = '0192a1b2-0000-7000-8000-0000000f0002.jpg';

const onScale = (mediaId: string) => ({ mediaId, kind: 'photo', shows: 'reading', lineNumber: null });
const waste = (extra: object) => JSON.stringify({ stockLocationId: '{trxId}', stockItemId: '{beefId}', baseUnits: 1_000, reason: 'spoiled', ...extra });

const files = {
  ...transferFiles,
  'phone-waste.json': waste({ proof: [onScale(PHOTO), onScale(SECOND_PHOTO)], gpsReading: null }),
  'phone-waste-pavilion.json': waste({ stockLocationId: '{pavilionLocationId}', proof: [onScale(PHOTO)], gpsReading: null }),
  'phone-waste-unknown-reason.json': waste({ reason: 'dropped-in-river', proof: [onScale(PHOTO)], gpsReading: null }),
  'waste-spoiled.json': waste({}),
  'waste-overproduced.json': waste({ baseUnits: 500, reason: 'overproduced' }),
};

const pairPhone: readonly RecipeStep[] = [
  { line: `${org.name} set-station --station-id ${PHONE} --stock-location-id {trxId} --name "TRX stock phone" --role stock --station-code S`, expect: 'accepted' },
  { line: `${org.name} bind-station --station-id ${PHONE} --stock-location-id {trxId} --claim-hash ${PHONE_CLAIM}`, expect: 'accepted' },
  { line: `${org.name} take-series --station-id ${PHONE} --series 1 --login-hash ${stationLoginHash(PHONE_LOGIN)} --as system:station-claim`, expect: 'accepted' },
];

const wasteOnPhone = recipe("the stock phone records waste at its own stock location with photos of it on the scale: stock on hand there goes down when it is recorded, and the phone's list of recent waste shows it, by the phone, waiting on a sign-off; waste at another stock location and a reason not on the owner's list are refused", {
  journey: 'wms.waste-on-stock-phone',
  intent:
    "KM TRX holds beef slices 5 kg worth RM 150.00 and has a stock phone paired to its stock location. At closing a crew member weighs 1 kg of spoiled beef, takes two photos of it on the scale and records it on the phone: TRX keeps 4 kg worth RM 120.00 at once, and the phone's recent waste shows the 1 kg at RM 30.00, its two photos, recorded by the phone and not yet signed off. The phone cannot record waste at KM Pavilion, and a reason not on the owner's list is refused; neither changes stock.",
  files,
  steps: [
    ...setUp,
    ...pairPhone,
    { line: `wms record-waste --from phone-waste.json ${asPhone}`, expect: 'accepted', events: ['waste recorded', 'gps reading recorded'], capture: { wasteId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 4_000, valueSen: 12_000 } } } },
    { line: `wms show waste-records --stock-location-id {trxId} ${asPhone}`, expect: 'rows', row: { movementId: '{wasteId}', stockItemId: '{beefId}', reason: 'spoiled', baseUnits: 1_000, costSen: 3_000, photos: [PHOTO, SECOND_PHOTO], recordedBy: { kind: 'device', stationId: PHONE }, signedOff: null } },
    { line: `wms record-waste --from phone-waste-pavilion.json ${asPhone}`, expect: { refused: 'another stock location' } },
    { line: `wms record-waste --from phone-waste-unknown-reason.json ${asPhone}`, expect: { refused: 'unknown waste reason' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 4_000, valueSen: 12_000 } } } },
  ],
});

const signOff = recipe("a manager of the stock location signs off the night's waste: the night shows how many records wait on a sign-off; one is signed off as logged, once; another is corrected as it is signed off, the original kept and stock on hand following the difference", {
  journey: 'wms.waste-sign-off',
  intent:
    "KM TRX holds beef slices 5 kg worth RM 150.00. Tonight 1 kg is thrown away as spoiled and 500 g as overproduced: the night shows two records, none signed off. The manager looks at the first, which is right, and signs it off as logged; signing it off again is refused. The photo of the second shows the tray on the scale: the manager corrects it to 300 g with the reason, which signs it off too. The original 500 g stays on the record as logged, TRX gets 200 g back at RM 6.00, holding 3.7 kg worth RM 111.00, and the night shows both signed off.",
  files,
  steps: [
    ...setUp,
    { line: 'wms record-waste --from waste-spoiled.json', expect: 'accepted', events: ['waste recorded'], capture: { spoiledId: 'events.0.payload.movementId' } },
    { line: 'wms record-waste --from waste-overproduced.json', expect: 'accepted', events: ['waste recorded'], capture: { overId: 'events.0.payload.movementId' } },
    { line: 'wms show waste-nights --stock-location-id {trxId}', expect: 'rows', row: { stockLocationId: '{trxId}', logged: 2, signedOff: 0 } },
    { line: 'wms sign-off-waste --stock-location-id {trxId} --movement-id {spoiledId} --revision 1', expect: 'accepted', events: ['waste signed off'] },
    { line: 'wms sign-off-waste --stock-location-id {trxId} --movement-id {spoiledId} --revision 1', expect: { refused: 'waste signed off already' } },
    { line: 'wms sign-off-waste --stock-location-id {trxId} --movement-id {overId} --revision 1 --base-units 300 --reason "The tray was on the scale"', expect: 'accepted', events: ['stock movement corrected', 'waste signed off'] },
    { line: 'wms show waste-records --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{overId}', baseUnits: 300, costSen: 900, logged: { baseUnits: 500, costSen: 1_500 } } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 3_700, valueSen: 11_100 } } } },
    { line: 'wms show waste-nights --stock-location-id {trxId}', expect: 'rows', row: { stockLocationId: '{trxId}', logged: 2, signedOff: 2 } },
  ],
});

const folders = recipe('each waste record is filed in its own folder in the media store when it is recorded, and filed again when it is signed off', {
  journey: 'wms.waste-folders',
  intent:
    "KM TRX throws away 1 kg of spoiled beef, recorded in the command centre with no photos. Its folder (docs/waste-folders.md) is written as soon as it is recorded: the record shows it filed, with no photos. The manager signs it off, and the folder is written again from the record as it now stands, still filed. The photos copied into the folder are proved by the domain tests, since a recipe cannot place a photo in the media store.",
  files,
  steps: [
    ...setUp,
    { line: 'wms record-waste --from waste-spoiled.json', expect: 'accepted', events: ['waste recorded'], capture: { wasteId: 'events.0.payload.movementId' } },
    { line: 'wms show waste-records --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{wasteId}', filing: { outcome: { status: 'filed', photos: 0 } } } },
    { line: 'wms sign-off-waste --stock-location-id {trxId} --movement-id {wasteId} --revision 1', expect: 'accepted', events: ['waste signed off'] },
    { line: 'wms show waste-records --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{wasteId}', signedOff: { by: { kind: 'staff' } }, filing: { outcome: { status: 'filed', photos: 0 } } } },
  ],
});

/** The recipes that prove waste on the stock phone, its nightly sign-off and its folders, on the transfer recipes' two locations and stock. */
export const wastePhoneRecipes = [wasteOnPhone, signOff, folders];
