import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { originAllowed, relayKey, startLanRelay, withKey } from './lan-relay.ts';

const KEY = 'k'.repeat(32);
let port = 18_700;
const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

/** A relay on a fresh port, closed after the test. */
function relayOn(): { readonly port: number; readonly relay: ReturnType<typeof startLanRelay> } {
  port += 1;
  const relay = startLanRelay(port, KEY);
  closing.push(relay.close);
  return { port, relay };
}

/** Opens a socket to `url`: the socket and what it hears once it is open, or null when the relay turns it away. */
async function connect(url: string): Promise<{ readonly socket: WebSocket; readonly heard: string[] } | null> {
  const socket = new WebSocket(url);
  const heard: string[] = [];
  socket.addEventListener('message', (event) => {
    heard.push(String(event.data));
  });
  const opened = await new Promise<boolean>((done) => {
    socket.addEventListener('open', () => {
      done(true);
    });
    socket.addEventListener('error', () => {
      done(false);
    });
  });
  if (!opened) return null;
  closing.push(() => {
    socket.close();
  });
  return { socket, heard };
}

/** A station on the relay with its key. */
async function station(at: number, id: string): Promise<{ readonly socket: WebSocket; readonly heard: string[] }> {
  const joined = await connect(`ws://127.0.0.1:${String(at)}/?key=${KEY}&station=${id}`);
  if (joined === null) throw new Error(`${id} could not join`);
  return joined;
}

const settle = () => new Promise((done) => setTimeout(done, 100));
const batch = (id: string, to: string) => JSON.stringify({ kind: 'batch', id, to, batch: { events: [] } });
const answer = (id: string) => JSON.stringify({ kind: 'answer', id, answer: { status: 'held', through: 1 } });

describe('the demo LAN relay', () => {
  it('hands a batch to the station it names only, and its answer to the sender only', async () => {
    const { port: at } = relayOn();
    const [kiosk, kitchen, other] = [await station(at, 'u1'), await station(at, 'kds-1'), await station(at, 'u2')];
    kiosk.socket.send(batch('b1', 'kds-1'));
    await settle();
    expect(kitchen.heard).toEqual([batch('b1', 'kds-1')]);
    expect(other.heard).toEqual([]);
    kitchen.socket.send(answer('b1'));
    await settle();
    expect(kiosk.heard).toEqual([answer('b1')]);
    expect(other.heard).toEqual([]);
  });

  it('takes no answer from a device the batch was not handed to, so no stranger can answer for the kitchen', async () => {
    const { port: at } = relayOn();
    const [kiosk, kitchen, stranger] = [await station(at, 'u1'), await station(at, 'kds-1'), await station(at, 'u2')];
    kiosk.socket.send(batch('b2', 'kds-1'));
    await settle();
    stranger.socket.send(answer('b2'));
    stranger.socket.send(answer('never-sent'));
    await settle();
    expect(kiosk.heard).toEqual([]);
    kitchen.socket.send(answer('b2'));
    kitchen.socket.send(answer('b2'));
    await settle();
    expect(kiosk.heard).toEqual([answer('b2')]);
  });

  it('turns away a device without the key or a station id', async () => {
    const { port: at, relay } = relayOn();
    expect(await connect(`ws://127.0.0.1:${String(at)}/?station=u1`)).toBeNull();
    expect(await connect(`ws://127.0.0.1:${String(at)}/?key=${'x'.repeat(32)}&station=u1`)).toBeNull();
    expect(await connect(`ws://127.0.0.1:${String(at)}/?key=${KEY}`)).toBeNull();
    expect(relay.joined()).toEqual([]);
  });

  it('takes a browser only from a page on this laptop', () => {
    expect(originAllowed(undefined)).toBe(true);
    expect(originAllowed('http://localhost:8090')).toBe(true);
    expect(originAllowed('http://127.0.0.1:8090')).toBe(true);
    expect(originAllowed('https://evil.example')).toBe(false);
    expect(originAllowed('http://192.168.1.20:8090')).toBe(false);
    expect(originAllowed('null')).toBe(false);
  });

  it('a station that joins again replaces its older socket, and batches reach the new one', async () => {
    const { port: at, relay } = relayOn();
    const kiosk = await station(at, 'u1');
    await station(at, 'kds-1');
    const again = await station(at, 'kds-1');
    await settle();
    expect(relay.joined()).toEqual(['kds-1', 'u1']);
    kiosk.socket.send(batch('b3', 'kds-1'));
    await settle();
    expect(again.heard).toEqual([batch('b3', 'kds-1')]);
  });

  it('listens on loopback only, so no other machine on the network can join', async () => {
    const { port: at } = relayOn();
    const outside = Object.values(networkInterfaces())
      .flatMap((entries) => entries ?? [])
      .find((entry) => entry.family === 'IPv4' && !entry.internal);
    if (outside === undefined) return;
    expect(await connect(`ws://${outside.address}:${String(at)}/?key=${KEY}&station=u2`)).toBeNull();
  });
});

describe("the relay's key", () => {
  it('is made once, kept readable by this user only, and the same on every ask', () => {
    const home = mkdtempSync(join(tmpdir(), 'relay-key-'));
    const key = relayKey(home);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(relayKey(home)).toBe(key);
    expect(readFileSync(join(home, 'demo-relay.key'), 'utf8').trim()).toBe(key);
    expect(statSync(join(home, 'demo-relay.key')).mode & 0o077).toBe(0);
  });

  it('rides on the relay address a demo build bundles', () => {
    expect(withKey('ws://127.0.0.1:8787', 'abc')).toBe('ws://127.0.0.1:8787/?key=abc');
  });
});
