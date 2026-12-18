import type { OutletId } from '../ids.ts';
import type { StoredEvent } from '../envelope.ts';
import { bodySizeProblem, type AnyCommandKind } from './command.ts';
import type { DownKind } from './down.ts';
import { SIZED_TYPES, type MediaId, type MediaSlotsJoin, type SingleSlot } from './media.ts';
import type { AnyEventKind } from './event.ts';
import type { AnyFeature, EditionJoin, OutletsJoin, StaffAccountsJoin, SeriesJoin } from './feature.ts';
import { gateProblem } from '../staff-access.ts';
import { authorityOf, whenClosedOf, type AnyStationReaction, type DecidedAt, type StationDayJoin } from './station.ts';
import type { AnyStationEffect } from './station-effect.ts';
import type { StationUploadJoin, UploadSale } from './upload.ts';
import type { StationPairingJoin, StockLocationNamesJoin } from './claim.ts';
import type { AnyProjection } from './projection.ts';
import type { AnyProcess } from './process.ts';
import type { AnySeam } from './seam.ts';
import type { AnyDownload } from './download.ts';
import type { AnyWebhook } from './webhook.ts';

/**
 * The registry: every feature manifest in @makan/domain, indexed. Built once
 * by `@makan/domain`'s index.ts; read by the cloud runtime, the CLI and
 * `pnpm features check` and `gen` (each feature's MAP.gen.md). Event kinds are a closed set in code
 * (ADR 0005 consequences): adding one is a code change with a manifest entry,
 * and the registry is where that set is enumerable.
 *
 * Construction fails loudly on a duplicate command or event kind across
 * features: a kind is owned by exactly one feature (ADR 0005 B.2).
 */
export interface Registry {
  readonly features: readonly AnyFeature[];
  feature(name: string): AnyFeature | undefined;
  commandKind(kind: string): { feature: AnyFeature; command: AnyCommandKind } | undefined;
  eventKind(kind: string, version: number): { feature: AnyFeature; event: AnyEventKind } | undefined;
  eventAsRead(kind: string, version: number, payload: unknown): { feature: AnyFeature; event: AnyEventKind; payload: unknown } | undefined;
  projection(feature: string, name: string): AnyProjection | undefined;
  process(feature: string, name: string): AnyProcess | undefined;
  seams(): readonly AnySeam[];
  /** Every feature's webhooks, in feature order, at most one per seam: what the cloud's inbound route hears (kit/webhook.ts). */
  webhooks(): readonly AnyWebhook[];
  /** Every feature's downloads with the feature that owns each: what the cloud's download route serves (kit/download.ts). */
  downloads(): readonly { readonly feature: string; readonly download: AnyDownload }[];
  /** Every projection of every feature, in a stable order: what the executor folds new events into. */
  projections(): readonly AnyProjection[];
  /** How a station keeps its business day, from the one feature that declares it; undefined when none does (a fixture registry). */
  stationDay(): StationDayJoin | undefined;
  /** The staff list the cloud reads access from, from the one feature that declares it; undefined when none does (a fixture registry, where no staff actor is admitted). */
  staffAccounts(): StaffAccountsJoin | undefined;
  /** Where a group's outlets are set up, from the one feature that declares it; undefined when none does. */
  outlets(): OutletsJoin | undefined;
  /** How a station marks a new series, from the one feature that declares it; undefined when none does (a fixture registry, whose stations never mark one). */
  series(): SeriesJoin | undefined;
  /** Which pillars a group runs, from the one feature that declares it; undefined when none does, and every group runs every pillar. */
  edition(): EditionJoin | undefined;
  /** Where the claim route finds a scanned device's binding, from the one feature that declares it; undefined when none does. */
  stationPairing(): StationPairingJoin | undefined;
  /** Where a stock location's name is read, from the one feature that declares it; undefined when none does. */
  stockLocationNames(): StockLocationNamesJoin | undefined;
  /** How the ingest route records an append it does not book, from the one feature that declares it; undefined when none does (a fixture registry, whose cloud takes no upload). */
  stationUpload(): StationUploadJoin | undefined;
  /** Every kind that records a sale, with what it is worth: what a kept-aside append's money is read from. */
  uploadSales(): readonly UploadSale[];
  /** Every feature's station reactions, in feature order: what the station runtime runs before every command and at boot, each due reaction before the next day step. */
  stationReactions(): readonly AnyStationReaction[];
  /** Every feature's station effects, in feature order: what the station runtime runs in its own loops, off the command queue (kit/station-effect.ts). */
  stationEffects(): readonly AnyStationEffect[];
  /** Every kind a feature sends down to stations (kit/down.ts), in feature order: nothing else leaves the cloud for a station. */
  downKinds(): readonly DownKind[];
  /** Whether the cloud sends this event to a station of `outletId`: a down kind, and that outlet's (fnb-pos docs/spec/station-sync.md 1.2); a station with no outlet (null) gets only the kinds that go to every station. */
  goesDown(event: StoredEvent, outletId: OutletId | null): boolean;
  /** The public photo a down event points at (its feature, slot and media id), or null: what a kiosk keeps for when it is offline. */
  photoOf(event: StoredEvent): { readonly feature: string; readonly slot: string; readonly mediaId: MediaId } | null;
  /** Where the group's single media slots are set, from the one feature that declares it; undefined when none does. */
  mediaSlots(): MediaSlotsJoin | undefined;
  /** Every feature's single media slots (`single`), in feature order: what `set media slot` may name and the Pictures page lists. */
  singleSlots(): readonly SingleSlot[];
  /** Each down kind at the newest version this registry reads: what a station built from it asks for, and what the cloud counts as the latest. */
  downReads(): Readonly<Record<string, number>>;
}

export function buildRegistry(features: readonly AnyFeature[]): Registry {
  const byName = new Map<string, AnyFeature>();
  const commands = new Map<string, { feature: AnyFeature; command: AnyCommandKind }>();
  const events = new Map<string, { feature: AnyFeature; event: AnyEventKind }>();
  const latest = new Map<string, { feature: AnyFeature; event: AnyEventKind }>();
  const seams: AnySeam[] = [];

  for (const feature of features) {
    if (byName.has(feature.name)) throw new Error(`feature '${feature.name}' is registered twice`);
    byName.set(feature.name, feature);
    for (const [kind, entry] of Object.entries(feature.commands)) {
      const owner = commands.get(kind);
      if (owner) throw new Error(`command kind '${kind}' is defined by both ${owner.feature.name} and ${feature.name}`);
      // 6.18, 6.21: a gate the types would refuse, reached here past them (a cast, a fixture), stops the registry.
      const problem = entry.command.actorKinds.includes('staff') ? gateProblem(entry.command.staff) : null;
      if (problem !== null) throw new Error(`${feature.name}: the staff gate of '${kind}' cannot stand: ${problem}`);
      // A body size the types would refuse, reached here past them (a spread command, a cast), stops the registry too.
      const sizeProblem = bodySizeProblem(entry.command);
      if (sizeProblem !== null) throw new Error(`${feature.name}: '${kind}' ${sizeProblem}`);
      commands.set(kind, { feature, command: entry.command });
    }
    for (const event of Object.values(feature.events)) {
      const key = eventKey(event.kind, event.kindVersion);
      const owner = events.get(key);
      if (owner) throw new Error(`event kind '${event.kind}' v${String(event.kindVersion)} is defined by both ${owner.feature.name} and ${feature.name}`);
      events.set(key, { feature, event });
      const newest = latest.get(event.kind);
      if (newest === undefined || newest.event.kindVersion < event.kindVersion) latest.set(event.kind, { feature, event });
    }
    for (const seam of feature.seams) if (!seams.includes(seam)) seams.push(seam);
  }

  const projections = features.flatMap((feature) => feature.projections);
  const keepers = features.filter((feature) => feature.stationDay !== undefined);
  const [keeper, second] = keepers;
  if (second !== undefined) throw new Error(`a station's business day is kept by both ${keeper?.name ?? ''} and ${second.name}`);
  const listers = features.filter((feature) => feature.staffAccounts !== undefined);
  const [lister, secondLister] = listers;
  if (secondLister !== undefined) throw new Error(`the staff list is declared by both ${lister?.name ?? ''} and ${secondLister.name}`);
  const [outletKeeper, secondOutletKeeper] = features.filter((feature) => feature.outlets !== undefined);
  if (secondOutletKeeper !== undefined) throw new Error(`outlets are set up by both ${outletKeeper?.name ?? ''} and ${secondOutletKeeper.name}`);
  const [seriesMarker, secondSeriesMarker] = features.filter((feature) => feature.series !== undefined);
  if (secondSeriesMarker !== undefined) throw new Error(`series are marked by both ${seriesMarker?.name ?? ''} and ${secondSeriesMarker.name}`);
  const [editionKeeper, secondEditionKeeper] = features.filter((feature) => feature.edition !== undefined);
  if (secondEditionKeeper !== undefined) throw new Error(`editions are kept by both ${editionKeeper?.name ?? ''} and ${secondEditionKeeper.name}`);
  if (editionKeeper?.edition !== undefined) {
    const { edition } = editionKeeper;
    if (commands.get(edition.set.kind)?.feature !== editionKeeper) throw new Error(`${editionKeeper.name}: sets the edition with '${edition.set.kind}', a command it does not own`);
    if (edition.set.ops !== true) throw new Error(`${editionKeeper.name}: '${edition.set.kind}' sets the edition, so only our ops issue it (ops)`);
    if (!editionKeeper.projections.includes(edition.projection)) throw new Error(`${editionKeeper.name}: keeps the edition in '${edition.projection.name}', a projection it does not own`);
  }
  const [uploadKeeper, secondUploadKeeper] = features.filter((feature) => feature.stationUpload !== undefined);
  if (secondUploadKeeper !== undefined) throw new Error(`uploads are kept aside by both ${uploadKeeper?.name ?? ''} and ${secondUploadKeeper.name}`);
  const [pairingKeeper, secondPairingKeeper] = features.filter((feature) => feature.stationPairing !== undefined);
  if (secondPairingKeeper !== undefined) throw new Error(`pairing QRs are held by both ${pairingKeeper?.name ?? ''} and ${secondPairingKeeper.name}`);
  const [placeKeeper, secondPlaceKeeper] = features.filter((feature) => feature.stockLocationNames !== undefined);
  if (secondPlaceKeeper !== undefined) throw new Error(`stock location names are kept by both ${placeKeeper?.name ?? ''} and ${secondPlaceKeeper.name}`);
  const sales = features.flatMap((feature) =>
    (feature.uploadSales ?? []).map((sale) => {
      if (Object.values(feature.events).every((event) => event.kind !== sale.kind.kind)) throw new Error(`${feature.name}: reads the sale of '${sale.kind.kind}', a kind it does not own`);
      return sale;
    }),
  );
  const [slotSetter, secondSlotSetter] = features.filter((feature) => feature.mediaSlots !== undefined);
  if (secondSlotSetter !== undefined) throw new Error(`single media slots are set by both ${slotSetter?.name ?? ''} and ${secondSlotSetter.name}`);
  if (slotSetter?.mediaSlots !== undefined && commands.get(slotSetter.mediaSlots.set.kind)?.feature !== slotSetter) throw new Error(`${slotSetter.name}: sets media slots with '${slotSetter.mediaSlots.set.kind}', a command it does not own`);
  const singleSlots: SingleSlot[] = [];
  for (const feature of features) {
    for (const [slot, spec] of Object.entries(feature.media?.slots ?? {})) {
      const named = `${feature.name}: the media slot '${slot}'`;
      if (spec.size !== undefined && !spec.types.every((type) => SIZED_TYPES.includes(type))) throw new Error(`${named} states a size, so it takes only ${SIZED_TYPES.join(', ')}`);
      if (spec.single !== true) continue;
      if (spec.public !== true || spec.uploadBy !== 'owner' || spec.size === undefined) throw new Error(`${named} is single, so it is public, uploaded by an owner and states its size`);
      if (spec.usedOn.length === 0 || spec.title === undefined) throw new Error(`${named} is single, so it states its title and where it is used`);
      singleSlots.push({ feature: feature.name, slot, title: spec.title, spec });
    }
  }
  const reactions = features.flatMap((feature) =>
    (feature.stationReactions ?? []).map((reaction) => {
      for (const issued of reaction.issues) {
        const owner = commands.get(issued.kind);
        if (owner?.feature !== feature) throw new Error(`${feature.name}: the station reaction '${reaction.name}' issues '${issued.kind}', a command it does not own`);
        const as = reaction.actor?.kind ?? 'device';
        if (!(owner.command.actorKinds as readonly string[]).includes(as)) throw new Error(`${feature.name}: the station reaction '${reaction.name}' issues '${issued.kind}' as a ${as} actor, which it does not allow`);
      }
      if (!feature.projections.includes(reaction.reads)) throw new Error(`${feature.name}: the station reaction '${reaction.name}' reads '${reaction.reads.name}', a projection it does not own`);
      return reaction;
    }),
  );
  const effectNames = new Set<string>();
  const effects = features.flatMap((feature) =>
    (feature.stationEffects ?? []).map((effect) => {
      const named = `${feature.name}: the station effect '${effect.name}'`;
      if (effectNames.has(effect.name)) throw new Error(`${named} is named twice: its name keys its marks and its command ids`);
      effectNames.add(effect.name);
      if (effect.issues.length === 0 && (effect.gives ?? []).length === 0) throw new Error(`${named} issues nothing: its settling command is the record that it ran (only an effect that gives a one-time value, which is never written down, may issue none)`);
      if (effect.kinds.length === 0) throw new Error(`${named} names no station kind it runs on`);
      for (const issued of effect.issues) {
        const owner = commands.get(issued.kind);
        if (owner?.feature !== feature) throw new Error(`${named} issues '${issued.kind}', a command it does not own`);
        if (authorityOf(owner.command) !== 'station') throw new Error(`${named} issues '${issued.kind}', which no station decides`);
        if (whenClosedOf(owner.command as DecidedAt) !== 'runs') throw new Error(`${named} issues '${issued.kind}', which a closed day would refuse: declare it whenClosed: 'runs'`);
        const as = effect.actor?.kind ?? 'device';
        if (!(owner.command.actorKinds as readonly string[]).includes(as)) throw new Error(`${named} issues '${issued.kind}' as a ${as} actor, which it does not allow`);
      }
      for (const kind of effect.on) if (!kind.traits.stationRaised) throw new Error(`${named} runs on '${kind.kind}', which no station raises`);
      for (const read of effect.reads ?? []) if (!projections.includes(read)) throw new Error(`${named} reads '${read.name}', a projection no feature registers`);
      if (!feature.seams.includes(effect.seam)) throw new Error(`${named} calls the ${effect.seam.name}, a seam the feature does not list`);
      return effect;
    }),
  );
  const webhookNames = new Set<string>();
  const webhookSeams = new Set<string>();
  const webhooks = features.flatMap((feature) =>
    (feature.webhooks ?? []).map((webhook) => {
      const named = `${feature.name}: the webhook '${webhook.name}'`;
      if (webhookNames.has(webhook.name)) throw new Error(`${named} is named twice: its name is the system actor its commands are issued as`);
      webhookNames.add(webhook.name);
      if (webhookSeams.has(webhook.seam.name)) throw new Error(`${named} hears the ${webhook.seam.name}, which another webhook hears: the route finds a webhook by its seam`);
      webhookSeams.add(webhook.seam.name);
      if (!feature.seams.includes(webhook.seam)) throw new Error(`${named} hears the ${webhook.seam.name}, a seam the feature does not list`);
      if (webhook.issues.length === 0) throw new Error(`${named} issues nothing`);
      for (const issued of webhook.issues) {
        const owner = commands.get(issued.kind);
        if (owner?.feature !== feature) throw new Error(`${named} issues '${issued.kind}', a command it does not own`);
        if (!(owner.command.actorKinds as readonly string[]).includes('system')) throw new Error(`${named} issues '${issued.kind}' as the system actor, which it does not allow`);
      }
      return webhook;
    }),
  );
  const downloads = features.flatMap((feature) => {
    const names = new Set<string>();
    return (feature.downloads ?? []).map((download) => {
      const named = `${feature.name}: the download '${download.name}'`;
      if (names.has(download.name)) throw new Error(`${named} is named twice: the route finds a download by its name`);
      names.add(download.name);
      if (!feature.projections.includes(download.projection)) throw new Error(`${named} renders '${download.projection.name}', a projection the feature does not register`);
      if (download.seam !== null && !feature.seams.includes(download.seam)) throw new Error(`${named} uses the ${download.seam.name}, a seam the feature does not list`);
      return { feature: feature.name, download };
    });
  });
  const downs = features.flatMap((feature) =>
    (feature.toStations ?? []).map((sent) => {
      const { kind } = sent.event;
      if (Object.values(feature.events).every((event) => event.kind !== kind)) throw new Error(`${feature.name}: sends down '${kind}', a kind it does not own`);
      if (sent.event.traits.stationRaised) throw new Error(`${feature.name}: sends down '${kind}', a kind a station raises`);
      if (sent.outletOf !== undefined && sent.event.traits.scope === 'outlet') throw new Error(`${feature.name}: '${kind}' is outlet-scoped: its envelope names the outlet, so it takes no outletOf`);
      return sent;
    }),
  );
  const downByKind = new Map(downs.map((sent) => [sent.event.kind, sent]));
  /** A down event's payload as its latest version reads it, or undefined when it cannot be read. */
  const asRead = (event: StoredEvent): unknown => {
    const read = latest.get(event.kind)?.event;
    if (read === undefined) return undefined;
    const payload = read.kindVersion === event.kindVersion ? event.payload : read.upcast[event.kindVersion]?.(event.payload);
    return payload === undefined ? undefined : read.payload.parse(payload);
  };
  const goesDown = (event: StoredEvent, outletId: OutletId | null): boolean => {
    const sent = downByKind.get(event.kind);
    if (sent === undefined) return false;
    if (sent.event.traits.scope === 'outlet') return (event as { readonly outletId?: OutletId }).outletId === outletId;
    if (sent.outletOf === undefined) return true;
    const payload = asRead(event);
    return payload !== undefined && sent.outletOf(payload) === outletId;
  };
  const photoOf = (event: StoredEvent) => {
    const sent = downByKind.get(event.kind);
    const owner = latest.get(event.kind)?.feature;
    if (sent?.photo === undefined || owner === undefined) return null;
    const payload = asRead(event);
    const photo = payload === undefined ? null : sent.photo(payload);
    return photo === null ? null : { feature: owner.name, slot: photo.slot, mediaId: photo.mediaId };
  };
  return Object.freeze({
    features: Object.freeze([...features]),
    feature: (name: string) => byName.get(name),
    commandKind: (kind: string) => commands.get(kind),
    eventKind: (kind: string, version: number) => events.get(eventKey(kind, version)),
    eventAsRead: (kind: string, version: number, payload: unknown) => {
      const found = latest.get(kind);
      if (found === undefined) return undefined;
      if (found.event.kindVersion === version) return { ...found, payload: found.event.payload.parse(payload) };
      const upcast = found.event.upcast[version];
      return upcast === undefined ? undefined : { ...found, payload: found.event.payload.parse(upcast(payload)) };
    },
    projection: (feature: string, name: string) => byName.get(feature)?.projections.find((p) => p.name === name),
    process: (feature: string, name: string) => byName.get(feature)?.processes.find((p) => p.name === name),
    seams: () => seams,
    webhooks: () => webhooks,
    downloads: () => downloads,
    projections: () => projections,
    stationDay: () => keeper?.stationDay,
    staffAccounts: () => lister?.staffAccounts,
    outlets: () => outletKeeper?.outlets,
    series: () => seriesMarker?.series,
    edition: () => editionKeeper?.edition,
    stationUpload: () => uploadKeeper?.stationUpload,
    stationPairing: () => pairingKeeper?.stationPairing,
    stockLocationNames: () => placeKeeper?.stockLocationNames,
    uploadSales: () => sales,
    stationReactions: () => reactions,
    stationEffects: () => effects,
    downKinds: () => downs,
    goesDown,
    photoOf,
    mediaSlots: () => slotSetter?.mediaSlots,
    singleSlots: () => singleSlots,
    downReads: () => Object.fromEntries(downs.map((sent) => [sent.event.kind, latest.get(sent.event.kind)?.event.kindVersion ?? sent.event.kindVersion])),
  });
}

function eventKey(kind: string, version: number): string {
  return `${kind}@${String(version)}`;
}
