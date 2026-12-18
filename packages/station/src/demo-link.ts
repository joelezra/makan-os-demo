import { Instant, StationId } from '@makan/contracts';
import type { StationAdapters } from './runtime/adapters.ts';
import type { Station } from './runtime/boot.ts';
import { keepPeersRunning, linkPeers } from './runtime/peers.ts';

type Transport = Pick<StationAdapters['peer transport'], 'deliver' | 'listen'>;
type PeerBatch = Parameters<Transport['deliver']>[1];
type PeerAnswer = Awaited<ReturnType<Parameters<Transport['listen']>[1]>>;

/**
 * A wire between demo stations that are not in one page: every message sent
 * reaches every other station on the wire. Two browser tabs share one by
 * BroadcastChannel (`tabWire`); two devices, through the laptop's relay
 * (`relayWire`).
 */
export interface DemoWire {
  send(message: DemoMessage): void;
  /** Calls `handler` with each message another station sent; returns the stop. */
  receive(handler: (message: DemoMessage) => void): () => void;
}

/** A batch for one station, or that station's answer to it. */
export type DemoMessage = { readonly kind: 'batch'; readonly id: string; readonly to: StationId; readonly batch: PeerBatch } | { readonly kind: 'answer'; readonly id: string; readonly answer: PeerAnswer };

/** How long a batch waits for its answer before the peer counts as unreachable (the next 1 s round sends it again). */
const ANSWER_MS = 3_000;

/** The shop LAN's delivery over a demo wire: a batch goes out to its station, and its answer comes back by the batch's id. */
export function wireTransport(wire: DemoWire, newId: () => string, answerMs = ANSWER_MS): Transport {
  const waiting = new Map<string, (answer: PeerAnswer) => void>();
  wire.receive((message) => {
    if (message.kind === 'answer') waiting.get(message.id)?.(message.answer);
  });
  return {
    deliver: (to, batch) =>
      new Promise((resolve) => {
        const id = newId();
        const done = (delivery: Awaited<ReturnType<Transport['deliver']>>) => {
          clearTimeout(timer);
          waiting.delete(id);
          resolve(delivery);
        };
        const timer = setTimeout(() => {
          done({ status: 'unreachable' });
        }, answerMs);
        waiting.set(id, done);
        wire.send({ kind: 'batch', id, to, batch });
      }),
    listen: (station, onBatch) =>
      wire.receive((message) => {
        if (message.kind !== 'batch' || message.to !== station) return;
        void onBatch(message.batch).then((answer) => {
          wire.send({ kind: 'answer', id: message.id, answer });
        });
      }),
  };
}

/** Two tabs of the laptop browser on one origin, as one shop LAN. */
export function tabWire(name: string): DemoWire {
  const channel = new BroadcastChannel(name);
  return {
    send: (message) => {
      channel.postMessage(message);
    },
    receive: (handler) => {
      const listener = (event: MessageEvent<DemoMessage>) => {
        handler(event.data);
      };
      channel.addEventListener('message', listener);
      return () => {
        channel.removeEventListener('message', listener);
      };
    },
  };
}

/** The port the laptop's relay listens on (`pnpm station lan-relay`). */
const RELAY_PORT = 8787;

/**
 * Two devices of a demo as one shop LAN: each joins the relay on the laptop
 * (`pnpm station lan-relay`) as its station, with the relay's key on `url`.
 * The relay hands a batch to the station it names and its answer back to the
 * sender only. A message sent while the relay is away is dropped, so its
 * batch reads as unreachable and the next round sends it again; the wire
 * joins again every second.
 */
export function relayWire(url: string, station: StationId): DemoWire & { readonly close: () => void } {
  const joinAt = new URL(url);
  joinAt.searchParams.set('station', station);
  const handlers = new Set<(message: DemoMessage) => void>();
  let socket: WebSocket | undefined;
  let closed = false;
  const join = () => {
    if (closed) return;
    const joined = new WebSocket(joinAt.toString());
    joined.onmessage = (event: MessageEvent<unknown>) => {
      const message = typeof event.data === 'string' ? messageOf(event.data) : undefined;
      if (message !== undefined) for (const handler of handlers) handler(message);
    };
    joined.onclose = () => {
      socket = undefined;
      setTimeout(join, 1_000);
    };
    socket = joined;
  };
  join();
  return {
    send: (message) => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    receive: (handler) => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    close: () => {
      closed = true;
      socket?.close();
    },
  };
}

/** A frame off the relay, as a demo message; anything else is no message. */
function messageOf(frame: string): DemoMessage | undefined {
  try {
    const message = JSON.parse(frame) as Partial<DemoMessage> | null;
    return (message?.kind === 'batch' || message?.kind === 'answer') && typeof message.id === 'string' ? (message as DemoMessage) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Which demo LAN a station joins, if any. Only a test outlet ever does:
 * - in the laptop browser with every seam emulated, `?lan=tab` (the other
 *   tabs of the browser) or `?lan=relay&key=<the relay's key>` (the relay on
 *   this laptop's loopback, as `pnpm station lan-relay` prints it);
 * - the installed app, only when its bundle names a relay
 *   (EXPO_PUBLIC_STATION_LAN_RELAY, set for a demo build): a normal build
 *   names none and joins nothing.
 */
export function demoLanOf(at: {
  readonly installedApp: boolean;
  readonly testOutlet: boolean;
  readonly emulated: boolean;
  /** The page's `?lan=`. */
  readonly asked: string | null;
  /** EXPO_PUBLIC_STATION_LAN_RELAY as the bundle holds it. */
  readonly bundled: unknown;
  /** The page's `?key=`: the relay's key. */
  readonly key: string | null;
}): { readonly over: 'tab' } | { readonly over: 'relay'; readonly url: string } | null {
  if (!at.testOutlet) return null;
  if (at.installedApp) return typeof at.bundled === 'string' && at.bundled !== '' ? { over: 'relay', url: at.bundled } : null;
  if (!at.emulated) return null;
  if (at.asked === 'tab') return { over: 'tab' };
  if (at.asked === 'relay' && at.key !== null && at.key !== '') return { over: 'relay', url: `ws://127.0.0.1:${String(RELAY_PORT)}/?key=${encodeURIComponent(at.key)}` };
  return null;
}

/** The demo's pair: kiosk u1 hands its paid orders to the KDS kds-1, which answers it. */
const DEMO_PEERS: Readonly<Record<string, readonly string[]>> = { u1: ['kds-1'], 'kds-1': ['u1'] };

/** Put `station` on the wire with its demo peer, delivering every second as at the outlet. Returns the stop. */
export function linkOverWire(station: Station, wire: DemoWire): () => void {
  const self = station.binding.stationId;
  const peers = (DEMO_PEERS[self] ?? []).map((id) => StationId.parse(id));
  const link = linkPeers({
    self,
    peers: () => peers,
    store: station.store,
    transport: wireTransport(wire, () => station.newCommandId()),
    executor: station.executor,
    clock: () => Instant.parse(new Date().toISOString()),
  });
  const stop = keepPeersRunning({
    link,
    executor: station.executor,
    onError: (error) => {
      console.error('the station could not deliver to its demo peer', error);
    },
  });
  return () => {
    stop();
    link.stop();
  };
}
