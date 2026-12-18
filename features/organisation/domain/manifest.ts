import { GROUP_ROW, declareFeature, defineFeature, down } from '@makan/contracts';
import { mediaStore } from '../../../seams/media-store/port/index.ts';
import { SetStation, BindStation, AddHost, SetEdition, EDITION_PILLARS, KeepStreamEventsAside, keptAsideIdOf, NameGroup, RemoveHost, RenameStation, ResumeHeldStream, SetBrand, UnbindStation, SetGroupClosing, SetMarket, SetOutlet, SetOutletClosing, StartSeries, TakeSeries, SetMediaSlot, SetLegalEntity, SetOutletLegalEntity, RevealLegalEntityPhone, commands } from './commands.ts';
import { decider } from './decider.ts';
import { BrandSet, EditionSet, GroupClosingSet, GroupNamed, HostAdded, HostRemoved, MarketSet, MediaSlotSet, OutletClosingSet, OutletSet, StationSet, StationBound, StationRenamed, StationUnbound, HeldStreamResumed, SeriesPassed, SeriesStarted, SeriesTaken, StreamEventsKeptAside, StreamHeldBack, LegalEntitySet, OutletLegalEntitySet, LegalEntityPhoneRevealed, events } from './events.ts';
import { edition, heldStreams, hostHolders, keptAsideEvents, loginHashOf, outlets, projections, stationLogins, stationTokenHash, stations, type EditionRow, type HeldStreamRow, type HostHolderRow, type OutletRow, type StationLoginRow, type StationRow } from './projections.ts';
import { legalEntityPhone, records } from './records.ts';
import { MEDIA_SLOTS } from './values.ts';
import { stationPairing } from './pairing.ts';

export const declared = declareFeature(commands, events)({
  name: 'organisation',
  pillar: 'none',
  intent: "The group's brands and outlets, the reporting hour that closes each outlet's business day, the stations bound to each outlet, the country the group and each outlet trade in, the hosts of its own domain its customer pages open on, how the group's and each outlet's business days close, and the group's legal entities and which one each outlet trades under.",
  commands: {
    'set brand': { command: SetBrand, emits: ['brand set'], refuses: ['unknown brand', 'logo given and removed', 'square logo given and removed'] },
    'name group': { command: NameGroup, emits: ['group named'], refuses: ['logo given and removed', 'square logo given and removed', 'header photo given and removed'] },
    'set outlet': { command: SetOutlet, emits: ['outlet set'], refuses: ['unknown outlet', 'unknown brand', 'market already set', 'trading mode fixed', 'business day would move'] },
    // `outside your outlets`: an outlet manager moving a station bound at an outlet not theirs (fnb-pos docs/spec/staff-roles.md R6, 6.4).
    // `station in another outlet`: station codes never move between outlets, so a device moves by a scan onto a station set at the other one (D-026 addendum 10.2).
    'set station': { command: SetStation, emits: ['station set'], refuses: ['unknown outlet', 'station in another outlet', 'station in another stock location', 'station code taken'] },
    // `pairing scan needed`: declared for a token bind of a kiosk or kitchen display at a trading outlet, raised in #290 once a scan gives a working login (D-026 addendum 10.2, deferred).
    'bind station': { command: BindStation, emits: ['station bound'], refuses: ['unknown outlet', 'outside your outlets', 'station not set', 'station in another outlet', 'station in another stock location', 'pairing QR already used', 'station code taken', 'pairing scan needed'] },
    'rename station': { command: RenameStation, emits: ['station renamed'], refuses: ['unknown station', 'station in another outlet', 'station in another stock location'] },
    // No 7 days, unlike a reset: a lost or stolen device is cut off at once (Joel 2026-12-03).
    'unbind station': { command: UnbindStation, emits: ['station unbound'], refuses: ['unknown station', 'station in another outlet', 'station in another stock location', 'reason missing'] },
    'take series': { command: TakeSeries, emits: ['series taken', 'series passed'], refuses: ['unknown station', 'series already taken', 'station not bound'] },
    'start series': { command: StartSeries, emits: ['series started'], refuses: [] },
    'keep stream events aside': { command: KeepStreamEventsAside, emits: ['stream events kept aside', 'stream held back'], refuses: ['unknown station'] },
    'resume held stream': { command: ResumeHeldStream, emits: ['held stream resumed'], refuses: ['unknown station', 'reason missing', 'not held back'] },
    'set market': { command: SetMarket, emits: ['market set'], refuses: ['market already set', 'market already in use'] },
    'add host': { command: AddHost, emits: ['host added'], refuses: ['host taken'] },
    'remove host': { command: RemoveHost, emits: ['host removed'], refuses: ['unknown host'] },
    'set edition': { command: SetEdition, emits: ['edition set'], refuses: [] },
    'set group closing': { command: SetGroupClosing, emits: ['group closing set'], refuses: [] },
    'set outlet closing': { command: SetOutletClosing, emits: ['outlet closing set'], refuses: ['unknown outlet'] },
    'set media slot': { command: SetMediaSlot, emits: ['media slot set'], refuses: [] },
    'set legal entity': { command: SetLegalEntity, emits: ['legal entity set'], refuses: ['unknown legal entity', 'legal entity already recorded', 'tin not valid'] },
    'set outlet legal entity': { command: SetOutletLegalEntity, emits: ['outlet legal entity set'], refuses: ['unknown outlet', 'unknown legal entity', 'legal entity in another market'] },
    'reveal legal entity phone': { command: RevealLegalEntityPhone, emits: ['legal entity phone revealed'], refuses: ['unknown legal entity'] },
  },
  events: {
    'brand set': BrandSet,
    'group named': GroupNamed,
    'outlet set': OutletSet,
    'station set': StationSet,
    'station bound': StationBound,
    'station renamed': StationRenamed,
    'station unbound': StationUnbound,
    'series taken': SeriesTaken,
    'series passed': SeriesPassed,
    'series started': SeriesStarted,
    'stream events kept aside': StreamEventsKeptAside,
    'stream held back': StreamHeldBack,
    'held stream resumed': HeldStreamResumed,
    'market set': MarketSet,
    'host added': HostAdded,
    'host removed': HostRemoved,
    'edition set': EditionSet,
    'group closing set': GroupClosingSet,
    'outlet closing set': OutletClosingSet,
    'media slot set': MediaSlotSet,
    'legal entity set': LegalEntitySet,
    'outlet legal entity set': OutletLegalEntitySet,
    'legal entity phone revealed': LegalEntityPhoneRevealed,
  },
});

export const manifest = defineFeature(declared, {
  decider,
  records,
  projections,
  processes: [],
  // An outlet's kiosks get that outlet's name, reporting hour and market, never another outlet's (station-sync.md 1.2).
  toStations: [down(OutletSet, { outletOf: (payload) => payload.outletId }), down(StationRenamed), down(LegalEntitySet), down(OutletLegalEntitySet, { outletOf: (payload) => payload.outletId }), down(HostAdded), down(HostRemoved)],
  seams: [mediaStore],
  media: { seam: mediaStore, slots: MEDIA_SLOTS },
  mediaSlots: { set: SetMediaSlot },
  identity: {
    record: legalEntityPhone,
    rowField: 'legalEntityId',
    reveals: [{ command: RevealLegalEntityPhone, event: LegalEntityPhoneRevealed, ids: 'legalEntityId', fields: { contactNumbers: ['versions'] } }],
  },
  consumes: [],
  edition: { projection: edition, key: GROUP_ROW, editions: EDITION_PILLARS, pillarsOf: (row) => EDITION_PILLARS[(row as EditionRow).edition], set: SetEdition },
  hostDirectory: { projection: hostHolders, groupOf: (row) => (row as HostHolderRow).groupId },
  outlets: { setBrand: SetBrand, setOutlet: SetOutlet },
  series: { start: StartSeries, started: SeriesStarted },
  stationPairing,
  stationPass: {
    projection: stations,
    stationOf: (row) => (row as StationRow).stationId,
    boundFilterOf: (stationId) => ({ stationId }),
    outletOf: (row) => (row as StationRow).outletId ?? null,
    stockLocationOf: (row) => (row as StationRow).stockLocationId ?? null,
    seriesOf: (row) => (row as StationRow).series,
    stationCodeOf: (row) => (row as StationRow).stationCode,
    currentLoginOf: (row) => (row as StationRow).loginHash,
    logins: stationLogins,
    // A token is kept as `legacy`, a scanned device's login as `login`: each form answers only for its own hash (D-026 shape addendum 8).
    loginKeysOf: (credential) => [
      { key: stationTokenHash(credential), form: 'legacy' },
      { key: loginHashOf(credential), form: 'login' },
    ],
    loginOf: (row) => row as StationLoginRow,
    uploadOnlyOf: (row) => (row as StationRow).uploadOnly,
  },
  // What the cloud's ingest route records of a kiosk stream beside its events (station-stream-epoch.md 10.2, 10.9).
  stationUpload: {
    keepAside: KeepStreamEventsAside,
    streams: heldStreams,
    stateOf: (row) => {
      const { held, keptAsideToday, shelvedOn } = row as HeldStreamRow;
      return { held, keptAsideToday, shelvedOn };
    },
    keptAside: keptAsideEvents,
    keptAsideIdOf,
    outlets,
    tradingOf: (row) => (row as OutletRow).trading ?? 'live',
  },
});
