import { describe, expect, it } from 'vitest';
import { device } from '../index.ts';
import { LanSettings, PEER_PORT } from '../settings.ts';

const key = 'a1'.repeat(32);

describe('the LAN device part', () => {
  const lan = device.real['lan'];
  if (lan === undefined) throw new Error('the device part offers lan');

  it('names the settings it needs', () => {
    expect(lan.fromEnv({})).toEqual({ ok: false, problems: ['needs PEER_LAN_PEERS, PEER_LAN_KEY'] });
  });

  it('reads each peer at its address, on the peer port unless one is named', () => {
    expect(LanSettings.parse({ PEER_LAN_PEERS: 'kds-1=192.168.1.20, u2=192.168.1.12:47500', PEER_LAN_KEY: key })).toEqual({
      peers: new Map([
        ['kds-1', { host: '192.168.1.20', port: PEER_PORT }],
        ['u2', { host: '192.168.1.12', port: 47500 }],
      ]),
      port: PEER_PORT,
      key,
    });
  });

  it('refuses a peer named by host name, a station id it cannot hold, and a key that is not 32 bytes', () => {
    expect(lan.fromEnv({ PEER_LAN_PEERS: 'kds-1=kitchen.local', PEER_LAN_KEY: key })).toEqual({ ok: false, problems: ["PEER_LAN_PEERS: 'kds-1=kitchen.local' is not <station>=<IPv4>[:<port>]"] });
    expect(lan.fromEnv({ PEER_LAN_PEERS: 'KDS 1=192.168.1.20', PEER_LAN_KEY: key })).toEqual({ ok: false, problems: ["PEER_LAN_PEERS: 'KDS 1=192.168.1.20' is not <station>=<IPv4>[:<port>]"] });
    expect(lan.fromEnv({ PEER_LAN_PEERS: 'kds-1=192.168.1.20', PEER_LAN_KEY: 'a1' })).toEqual({ ok: false, problems: ['PEER_LAN_KEY is 64 hex digits (32 bytes)'] });
  });

  it('refuses a peer with an extra segment, and a station named twice', () => {
    for (const peers of ['kds-1=192.168.1.20:47500:9', 'kds-1=192.168.1.20=x']) {
      expect(lan.fromEnv({ PEER_LAN_PEERS: peers, PEER_LAN_KEY: key })).toEqual({ ok: false, problems: [`PEER_LAN_PEERS: '${peers}' is not <station>=<IPv4>[:<port>]`] });
    }
    expect(lan.fromEnv({ PEER_LAN_PEERS: 'kds-1=192.168.1.20,kds-1=192.168.1.21', PEER_LAN_KEY: key })).toEqual({ ok: false, problems: ["PEER_LAN_PEERS: 'kds-1' is named twice"] });
  });

  it('with its settings but no LAN module, a problem, never an adapter', () => {
    expect(lan.fromEnv({ PEER_LAN_PEERS: 'kds-1=192.168.1.20', PEER_LAN_KEY: key })).toEqual({ ok: false, problems: ['the peer transport runs lan, which needs the station Android build and its LAN module (#282)'] });
  });
});

/** The LAN adapter over node:net on loopback: the port's contract (port/tests/contract.ts), then what only a real LAN can do. */
describe('the LAN adapter on loopback sockets (#282)', () => {
  it.todo("runs the port's contract, as the emulator does");
  it.todo('a request without a valid MAC under the outlet key is closed unanswered, and the listener takes nothing');
  it.todo('an answer without a valid MAC for this request is unreachable, so a forged answer never moves a cursor');
  it.todo('a peer that takes the connection and never answers is unreachable within the exchange limit');
  it.todo('a listener whose ingest fails gives the sender unreachable, and the next delivery is answered');
  it.todo('a peer the settings do not name is unreachable, and its batches are not taken');
});
