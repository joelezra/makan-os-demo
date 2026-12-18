import { describe, expect, it } from 'vitest';
import { Instant } from '@makan/contracts';
import { DEMO_SHOP } from '../../demo-shop.ts';
import type { StationBinding } from '../binding.ts';
import { adapterCheck, bootStation } from '../boot.ts';

const at = () => Instant.parse('2026-11-18T12:05:00+08:00');
const kiosk = DEMO_SHOP['u1'];
const kitchen = DEMO_SHOP['kds-1'];
if (kiosk === undefined || kitchen === undefined) throw new Error('the demo shop has u1 and kds-1');

const lanSettings = { PEER_LAN_PEERS: 'kds-1=192.168.1.20,u2=192.168.1.12', PEER_LAN_KEY: '0'.repeat(64) };
const onDevices = (binding: StationBinding): StationBinding => ({
  ...binding,
  trading: { mode: 'live' },
  adapters: {
    ...binding.adapters,
    ...(binding.kind === 'unattended' && { scale: 'aclas-os2', scanner: 'key-wedge', 'card terminal': 'ghl-x990' }),
    'station event store': 'sqlite',
    'station login': 'keystore',
    'cloud link': 'https',
    'peer transport': 'lan',
  },
});

/** The kiosk prints its receipts, and the printer has no device adapter yet: a live kiosk fails F16 on it until one lands. */
const noDeviceAdapterYet = (binding: StationBinding) => (binding.kind === 'unattended' ? ['printer runs its emulator on a live outlet'] : []);

describe('the shop LAN on a live outlet (#282)', () => {
  for (const binding of [kiosk, kitchen]) {
    it(`${binding.kind}: a binding that picks a device adapter for every seam it runs, the LAN adapter included, passes F16 with no emulated seam`, () => {
      const pending = noDeviceAdapterYet(binding);
      expect(adapterCheck(onDevices(binding))).toEqual(pending.length === 0 ? { ok: true } : { ok: false, problems: pending });
      expect(adapterCheck({ ...onDevices(binding), adapters: { ...onDevices(binding).adapters, 'peer transport': 'emulator' } })).toEqual({ ok: false, problems: ['peer transport runs its emulator on a live outlet', ...pending].sort() });
    });
  }

  it('a station that picks the LAN adapter where it cannot run boots, opens no sales and says why', async () => {
    const station = await bootStation({ ...kiosk, adapters: { ...kiosk.adapters, 'peer transport': 'lan' }, settings: { 'peer transport': lanSettings } }, { clock: at });
    expect(station.adapters).toEqual({ ok: false, problems: ['the peer transport runs lan, which needs the station Android build and its LAN module (#282)'] });
  });
});

/** The kitchen display's journeys on the station path: two booted stations, each on its own LAN adapter over loopback sockets. */
describe('the kitchen ticket over the LAN adapter, kiosk u1 to kds-1 on loopback sockets (#282)', () => {
  it.todo('ticket-on-payment: an order kiosk u1 sends to the kitchen shows on kds-1 as one ticket within 3 seconds');
  it.todo('ticket-on-payment: a paid bill puts its ticket on kds-1, once the bill is issued on the station (#266, #267)');
  it.todo('late-ticket-keeps-wait: kds-1 unreachable when the order is sent; on reconnect the ticket arrives once, in order, with its time since payment');
  it.todo('restart-keeps-tickets: kds-1 restarts between two orders and receives what it missed, no ticket lost or shown twice');
  it.todo('paper-while-unreachable: an answer lost on the LAN, then the re-send: kds-1 shows the order once');
});
