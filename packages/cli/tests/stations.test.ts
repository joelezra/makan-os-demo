import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { authorityOf, cliName } from '@makan/contracts';
import { registry } from '@makan/domain';
import { main } from '../src/main.ts';

/**
 * The emulator holds the demo shop's stations side by side, each on its own
 * store, one CLI process per line as a person runs them: a kiosk line and a
 * KDS line in the same `--state` folder, each station keeping its own stream
 * between lines.
 */
let state: string;
beforeEach(() => {
  state = mkdtempSync(join(tmpdir(), 'pos-stations-test-'));
});
afterEach(() => {
  rmSync(state, { recursive: true, force: true });
});

async function pos(...args: string[]) {
  let out = '';
  let err = '';
  const code = await main(['node', 'pos', ...args, '--emulator', '--json', '--state', state], { out: (text) => (out += text), err: (text) => (err += text) }, registry);
  if (out === '') throw new Error(`pos ${args.join(' ')}: exit ${String(code)}, no envelope: ${err}`);
  return { code, envelope: JSON.parse(out) as { ok: boolean; result: { outcome: string; rows?: Record<string, unknown>[]; issues?: unknown[]; events?: { commandId: string }[] } } };
}

/** The station's open day, read through the feature that keeps it: named from the registry, as F04 asks of code outside a feature. */
const keeper = registry.features.find((feature) => feature.stationDay !== undefined);
const dayProjection = registry.stationDay()?.projection.name;
if (keeper === undefined || dayProjection === undefined) throw new Error('no feature keeps the station day');
const showDay = (station: string, at: string) => pos(cliName(keeper.name), 'show', dayProjection, '--station', station, at);

/** A command a station's own device issues with no more said: named from the registry, as above. */
const commandsOfDevices = registry.features.flatMap((feature) => Object.entries(feature.commands).flatMap(([kind, { command }]) => (authorityOf(command) === 'station' && command.actorKinds.includes('device') && command.schema.safeParse({}).success ? [[cliName(feature.name), cliName(kind)] as const] : [])));

describe('the demo shop stations on the emulator', () => {
  it('a kiosk and the KDS each keep their own stream in one state folder, across processes', { timeout: 30_000 }, async () => {
    const at = '--at=2026-11-18T09:00:00+08:00';
    const kiosk = await showDay('u1', at);
    expect(kiosk.envelope.result).toMatchObject({ outcome: 'rows', rows: [{ stationId: 'u1', day: 'open' }] });
    const kds = await showDay('kds-1', at);
    expect(kds.envelope.result).toMatchObject({ outcome: 'rows', rows: [{ stationId: 'kds-1', day: 'open' }] });
    const again = await showDay('u1', at);
    expect(again.envelope.result).toMatchObject({ outcome: 'rows', rows: [{ stationId: 'u1', day: 'open' }] });
  });

  it("the station event store seam reaches each station's own store: its inbox by station, and a full disk the station then hits", { timeout: 30_000 }, async () => {
    const storeSeam = cliName('station event store');
    await expect(pos('seam', storeSeam, 'arm', 'disk-full')).rejects.toThrow('run a --station line first');
    await showDay('u1', '--at=2026-11-18T09:00:00+08:00');
    const inbox = await pos('seam', storeSeam, 'inbox', '--key', 'u1');
    expect(inbox.envelope.result).toMatchObject({ u1: { streamId: 'u1@1', stationId: 'u1' } });
    expect((await pos('seam', storeSeam, 'arm', 'disk-full')).code).toBe(0);
    await expect(showDay('u1', '--at=2026-11-19T09:00:00+08:00')).rejects.toThrow('disk full');
  });

  it('a line at a station with a request id in capitals is refused clearly and writes nothing, and the same line in small letters is taken once', { timeout: 30_000 }, async () => {
    const [device] = commandsOfDevices;
    if (device === undefined) throw new Error("no feature has a command a station's device issues with nothing said");
    const at = '--at=2026-11-18T09:00:00+08:00';
    const line = (id: string) => pos(...device, '--station', 'u1', at, '--command-id', id);
    const stores = () => readFileSync(join(state, 'stations-v2.json'), 'utf8');
    const [control, id] = ['0192a1b2-0000-7abc-8def-000000000001', '0192a1b2-0000-7abc-8def-000000000002'];
    const opened = await showDay('u1', at);
    const blank = stores();
    // Control: a small-letter id is taken, and what it writes shows in the station's store.
    expect((await line(control)).envelope.result).toMatchObject({ outcome: 'accepted', events: [{ commandId: control }] });
    const before = stores();
    expect(before).not.toBe(blank);

    for (const odd of [id.toUpperCase(), id.replace('a', 'A')]) {
      const refused = await line(odd);
      expect({ code: refused.code, ok: refused.envelope.ok, result: refused.envelope.result }).toEqual({ code: 2, ok: false, result: { outcome: 'invalid', issues: [{ path: 'commandId', message: expect.stringMatching(/small letters/) as string }] } });
      expect(stores()).toBe(before);
    }
    expect((await showDay('u1', at)).envelope.result).toEqual(opened.envelope.result);

    const taken = await line(id);
    expect(taken.envelope.result).toMatchObject({ outcome: 'accepted', events: [{ commandId: id }] });
    expect(taken.envelope.result.events).toHaveLength(1);
    expect((await line(id)).envelope.result).toEqual(taken.envelope.result);
    expect(stores().split(`"commandId": "${id}"`).length - 1, 'events the station keeps of the request').toBe(1);
  });
});
