import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';

/**
 * The demo's shop LAN between devices (`pnpm station lan-relay`): kiosk u1
 * on a demo APK (EXPO_PUBLIC_STATION_LAN_RELAY) and the kitchen display in
 * this laptop's browser (`?station=kds-1&lan=relay&key=...`) each join it as
 * their station (packages/station/src/demo-link.ts). Test outlets only; no
 * live station joins a relay.
 *
 * It listens on this laptop's loopback only: the kiosk reaches it through
 * `adb reverse tcp:8787 tcp:8787`. A device joins only with the relay's key
 * and its station id, and a browser only from a page on this laptop. A batch
 * goes to the one device of the station it names; its answer is taken only
 * from that device and goes only to the batch's sender, so no other device
 * can answer for a station it is not.
 */
export const RELAY_HOST = '127.0.0.1';

/** How long the relay holds a batch's route for its answer; the sender gives up sooner (demo-link.ts ANSWER_MS). */
const ROUTE_MS = 10_000;

const STATION = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** What a device sends: a batch for one station, or the answer to a batch it was sent. */
type Frame = { readonly kind: 'batch'; readonly id: string; readonly to: string } | { readonly kind: 'answer'; readonly id: string };

function frameOf(text: string): Frame | undefined {
  try {
    const frame = JSON.parse(text) as { kind?: unknown; id?: unknown; to?: unknown } | null;
    if (frame === null || typeof frame.id !== 'string' || frame.id.length > 100) return undefined;
    if (frame.kind === 'batch' && typeof frame.to === 'string') return { kind: 'batch', id: frame.id, to: frame.to };
    if (frame.kind === 'answer') return { kind: 'answer', id: frame.id };
    return undefined;
  } catch {
    return undefined;
  }
}

/** A page on this laptop, or a device with no browser origin (the app's socket names its own address). */
export function originAllowed(origin: string | undefined): boolean {
  if (origin === undefined || origin === '') return true;
  try {
    const { protocol, hostname } = new URL(origin);
    return (protocol === 'http:' || protocol === 'https:') && (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]');
  } catch {
    return false;
  }
}

function sameKey(given: string, key: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function startLanRelay(port: number, key: string): { readonly close: () => Promise<void>; readonly joined: () => readonly string[] } {
  const stations = new Map<string, WebSocket>();
  const routes = new Map<string, { readonly from: WebSocket; readonly to: WebSocket; readonly timer: ReturnType<typeof setTimeout> }>();
  const relay = new WebSocketServer({
    port,
    host: RELAY_HOST,
    verifyClient: ({ origin, req }: { readonly origin: string | undefined; readonly req: { readonly url?: string } }) => {
      const query = new URL(req.url ?? '/', 'ws://relay').searchParams;
      return originAllowed(origin) && sameKey(query.get('key') ?? '', key) && STATION.test(query.get('station') ?? '');
    },
  });
  relay.on('connection', (device: WebSocket, req: { readonly url?: string }) => {
    const station = new URL(req.url ?? '/', 'ws://relay').searchParams.get('station') ?? '';
    // A station that joins again (a reload, a reconnect) replaces its older socket.
    stations.get(station)?.close();
    stations.set(station, device);
    device.on('message', (data, binary) => {
      if (binary) return;
      const text = String(data);
      const frame = frameOf(text);
      if (frame === undefined) return;
      if (frame.kind === 'batch') {
        const to = stations.get(frame.to);
        if (to === undefined || to === device || to.readyState !== to.OPEN || routes.has(frame.id)) return;
        const timer = setTimeout(() => routes.delete(frame.id), ROUTE_MS);
        routes.set(frame.id, { from: device, to, timer });
        to.send(text, { binary: false });
        return;
      }
      const route = routes.get(frame.id);
      if (route?.to !== device) return;
      clearTimeout(route.timer);
      routes.delete(frame.id);
      if (route.from.readyState === route.from.OPEN) route.from.send(text, { binary: false });
    });
    device.on('close', () => {
      if (stations.get(station) === device) stations.delete(station);
    });
  });
  return {
    joined: () => [...stations.keys()].sort(),
    close: () =>
      new Promise((done) => {
        for (const route of routes.values()) clearTimeout(route.timer);
        for (const device of relay.clients) device.terminate();
        relay.close(() => {
          done();
        });
      }),
  };
}

/** The relay's key, made once and kept in `home` (.data/station, never committed): the relay checks it, and a demo build and the laptop page carry it. */
export function relayKey(home: string): string {
  const file = join(home, 'demo-relay.key');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  mkdirSync(home, { recursive: true });
  const key = randomBytes(16).toString('hex');
  writeFileSync(file, `${key}\n`, { mode: 0o600 });
  return key;
}

/** A relay address with the key on it, as a demo build bundles it. */
export function withKey(url: string, key: string): string {
  const keyed = new URL(url);
  keyed.searchParams.set('key', key);
  return keyed.toString();
}
