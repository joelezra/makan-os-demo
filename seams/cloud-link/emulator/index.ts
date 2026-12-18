import { defineEmulator, type ClaimRequest, type Delivery, type EmulatorControls, type OutletId, type Sequence, type StationId, type StoredEvent, type StreamBatch } from '@makan/contracts';
import { CLOUD_LINK_SCENARIOS, cloudLink, cloudLinkTraits, type ClaimResult, type CloudCommand, type CloudCommandResult, type CloudLinkAdapter, type CloudShow, type CloudShowResult, type PullRequest, type PullResult } from '../port/index.ts';

type Scenario = (typeof CLOUD_LINK_SCENARIOS)[number];

export interface CloudLinkEmulatorState {
  readonly scenario: Scenario;
  /** The down events the emulated cloud holds for this station's outlet, in sequence order. */
  readonly held: readonly StoredEvent[];
  /** The head of the emulated group stream: at least the last held event's sequence. */
  readonly head: Sequence | 0;
  readonly copy: string;
  readonly binding: { readonly stationId: StationId; readonly outletId: OutletId };
  /** The most events one answer carries. */
  readonly most: number;
  /** The photos the emulated cloud serves, by media id: where the kiosk keeps each. */
  readonly photos: Readonly<Record<string, string>>;
}

export interface CloudLinkEmulator extends CloudLinkAdapter, EmulatorControls<Scenario, PullRequest> {
  /** The cloud records down events for this station's outlet: the next pulls answer them. */
  publish(events: readonly StoredEvent[]): void;
  /** The cloud's down set changes (a feature sends down another kind): the station must build a new copy. */
  changeCopy(copy: string): void;
  /** How the emulated cloud answers a command the kiosk runs, at once or when a test releases it: none given, every command fails as with no cloud. */
  answerCommands(answer: (request: CloudCommand) => CloudCommandResult | Promise<CloudCommandResult>): void;
  /** How the emulated cloud answers an upload, the stream's events as the station sent them: none given, every upload is unreachable as with no cloud. */
  answerUploads(answer: (batch: StreamBatch) => Delivery | Promise<Delivery>): void;
  /** How the emulated cloud answers a projection read the kiosk asks: none given, every read fails as with no cloud. */
  answerShows(answer: (request: CloudShow) => CloudShowResult | Promise<CloudShowResult>): void;
  /** How the emulated cloud answers a claim: none given, every claim waits, as before any scan. */
  answerClaims(answer: (request: ClaimRequest) => ClaimResult | Promise<ClaimResult>): void;
  /** The cloud serves this photo: a kiosk that asks for it keeps it at `uri`. */
  publishPhoto(mediaId: string, uri: string): void;
  state(): CloudLinkEmulatorState;
}

const DEFAULT_BINDING = { stationId: 'u1' as StationId, outletId: '0192a1b2-0000-7000-8000-0000000de301' as OutletId };

/**
 * A station's cloud with no network: it answers pulls from the down events
 * it was given, as the route does (station-sync.md 1.3), kinds and versions
 * filtered by what the station reads, at most `most` per answer.
 *
 *  answers  -> pulls are answered
 *  offline  -> every pull fails, as with no network
 *  unknown  -> the cloud does not know the station's login
 *  replaced -> the station was bound again: its login only uploads
 *
 * A claim is answered as the cloud given by `answerClaims` answers it (none
 * given: waiting), unless the link is offline (failed); it carries no login,
 * so `unknown` and `replaced` answer it as `answers` does.
 *
 * An upload is answered as the cloud given by `answerUploads` answers it,
 * unless the link is offline (unreachable) or the cloud does not know the
 * login (`unknown`); a replaced station's login still uploads.
 *
 * `observed()` lists the pulls asked.
 */
export function cloudLinkEmulator(restored?: Partial<CloudLinkEmulatorState>): CloudLinkEmulator {
  let scenario: Scenario = restored?.scenario ?? 'answers';
  let held: StoredEvent[] = [...(restored?.held ?? [])];
  let head: Sequence | 0 = restored?.head ?? 0;
  let copy = restored?.copy ?? 'copy-1';
  const binding = restored?.binding ?? DEFAULT_BINDING;
  const most = restored?.most ?? 500;
  let asked: PullRequest[] = [];
  let photos: Record<string, string> = { ...(restored?.photos ?? {}) };
  const noCloud = (): CloudCommandResult => ({ outcome: 'failed', cause: 'no cloud answers commands (emulated)' });
  let commands: (request: CloudCommand) => CloudCommandResult | Promise<CloudCommandResult> = noCloud;
  const noUploads = (): Delivery => ({ status: 'unreachable', cause: 'no cloud takes uploads (emulated)' });
  let uploads: (batch: StreamBatch) => Delivery | Promise<Delivery> = noUploads;
  const noShows = (): CloudShowResult => ({ outcome: 'failed', cause: 'no cloud answers reads (emulated)' });
  let shows: (request: CloudShow) => CloudShowResult | Promise<CloudShowResult> = noShows;
  const noScan = (): ClaimResult => ({ claim: 'waiting' });
  let claims: (request: ClaimRequest) => ClaimResult | Promise<ClaimResult> = noScan;
  const answer = (request: PullRequest): PullResult => {
    const events: StoredEvent[] = [];
    let through: Sequence | 0 = request.after;
    for (const event of held) {
      if (event.sequence <= request.after) continue;
      const version = request.reads[event.kind];
      if (version !== undefined) {
        if (event.kindVersion > version) return { outcome: 'answered', answer: { copy, events, through, more: false, blocked: { kind: event.kind, version: event.kindVersion, at: event.sequence }, binding } };
        events.push(event);
      }
      through = event.sequence;
      if (events.length >= most) return { outcome: 'answered', answer: { copy, events, through, more: true, blocked: null, binding } };
    }
    return { outcome: 'answered', answer: { copy, events, through: head > through ? head : through, more: false, blocked: null, binding } };
  };
  return {
    pull(request) {
      asked.push(request);
      switch (scenario) {
        case 'answers':
          return Promise.resolve(answer(request));
        case 'offline':
          return Promise.resolve({ outcome: 'failed', cause: 'no network (emulated)' });
        case 'unknown':
          return Promise.resolve({ outcome: 'unknown' });
        case 'replaced':
          return Promise.resolve({ outcome: 'replaced' });
      }
    },
    photo(ref) {
      const uri = scenario === 'answers' ? photos[ref.mediaId] : undefined;
      return Promise.resolve(uri === undefined ? null : { uri });
    },
    command(request) {
      return Promise.resolve(scenario === 'answers' ? commands(request) : { outcome: 'failed', cause: `the cloud link is ${scenario} (emulated)` });
    },
    answerCommands(answer) {
      commands = answer;
    },
    async upload(batch) {
      switch (scenario) {
        case 'offline':
          return { status: 'unreachable', cause: 'no network (emulated)' };
        case 'unknown':
          return { status: 'unknown' };
        case 'answers':
        case 'replaced':
          return uploads(batch);
      }
    },
    answerUploads(answer) {
      uploads = answer;
    },
    show(request) {
      return Promise.resolve(scenario === 'answers' ? shows(request) : { outcome: 'failed', cause: `the cloud link is ${scenario} (emulated)` });
    },
    answerShows(answer) {
      shows = answer;
    },
    async claim(request) {
      return scenario === 'offline' ? { claim: 'failed', cause: 'no network (emulated)' } : claims(request);
    },
    answerClaims(answer) {
      claims = answer;
    },
    publishPhoto(mediaId, uri) {
      photos = { ...photos, [mediaId]: uri };
    },
    publish(events) {
      for (const event of events) {
        if (event.sequence <= head) throw new Error(`the cloud link emulator holds the stream through ${String(head)}: publish ${String(event.sequence)} after it`);
        held = [...held, event];
        head = event.sequence;
      }
    },
    changeCopy(next) {
      copy = next;
    },
    arm(armed) {
      if (!(CLOUD_LINK_SCENARIOS as readonly string[]).includes(armed)) throw new Error(`the cloud link emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...asked],
    state: () => ({ scenario, held: [...held], head, copy, binding, most, photos: { ...photos } }),
    reset() {
      scenario = 'answers';
      held = [];
      head = 0;
      copy = 'copy-1';
      asked = [];
      photos = {};
      commands = noCloud;
      uploads = noUploads;
      shows = noShows;
      claims = noScan;
    },
  };
}

export const emulator = defineEmulator({
  seam: cloudLink,
  traits: cloudLinkTraits,
  create: (restored?: Partial<CloudLinkEmulatorState>) => cloudLinkEmulator(restored),
  state: (emulator: CloudLinkEmulator) => emulator.state(),
});
