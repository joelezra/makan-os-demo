import { describe, expect, it, vi } from 'vitest';
import { Instant, stationStream } from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { DEMO_SHOP } from '../../demo-shop.ts';
import type { StationBinding } from '../binding.ts';
import { bootWhenStored } from '../boot.ts';

/**
 * The kiosk's SQLite store on a disk too full to create its tables: the
 * database the device adapter opens is node:sqlite in memory here, standing
 * in for expo-sqlite, and the first two opens fail as SQLite does on a full
 * disk (SQLITE_FULL, errcode 13).
 */
const disk = vi.hoisted(() => ({ opens: 0, fullOpens: 2, open: [] as { readonly isOpen: boolean }[] }));
vi.mock('../../../../../seams/station-event-store/device/expo.web.ts', () => {
  // Node's own module, not bundled: the station project bundles its tests as Metro does for a browser.
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  type Value = string | number | null;
  return {
    expoSqlite: () => {
      disk.opens += 1;
      const full = disk.opens <= disk.fullOpens;
      const raw = new DatabaseSync(':memory:');
      disk.open.push(raw);
      return {
        exec(sql: string) {
          if (full && /\bCREATE\b/i.test(sql)) throw Object.assign(new Error('database or disk is full'), { errcode: 13 });
          raw.exec(sql);
        },
        run: (sql: string, params: readonly Value[] = []) => Number(raw.prepare(sql).run(...params).changes),
        get: (sql: string, params: readonly Value[] = []) => raw.prepare(sql).get(...params),
        all: (sql: string, params: readonly Value[] = []) => raw.prepare(sql).all(...params),
        close: () => {
          raw.close();
        },
      };
    },
  };
});

const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');
const at = () => Instant.parse('2026-11-07T03:00:00+08:00');

describe('station boot on the SQLite store', () => {
  it('a disk too full to build the store shows the full-disk screen and tries again, and boots on the store once it builds', async () => {
    const onDisk: StationBinding = { ...u1, adapters: { ...u1.adapters, 'station event store': 'sqlite' } };
    const devices = emulators();
    let full = 0;
    const station = await bootWhenStored(onDisk, { clock: at, devices, onFull: () => { full += 1; }, wait: () => Promise.resolve() });
    expect(full).toBe(2);
    expect(disk.opens).toBe(3);
    expect(disk.open.map((each) => each.isOpen)).toEqual([false, false, true]);
    expect(station.store).not.toBe(devices['station event store']);
    expect(station.adapters).toEqual({ ok: true });
    expect(await station.store.read(stationStream(u1.stationId, u1.series), 0, 10)).not.toHaveLength(0);
  });
});
