import { describe, expect, it } from 'vitest';
import { EMULATED_ISSUES, emulator, issueTrackerEmulator } from '../index.ts';

const request = (key: string) => ({ title: '[bug] It broke', body: 'It broke', labels: ['report', 'bug'], linkPath: '/g/x/items?item=y', idempotencyKey: key });

describe('issue tracker emulator', () => {
  it('opens issues numbered from 1, one per idempotency key', async () => {
    const tracker = issueTrackerEmulator();
    expect(await tracker.open(request('e1'))).toEqual({ status: 'opened', number: 1, url: `${EMULATED_ISSUES}/1` });
    expect(await tracker.open(request('e1'))).toEqual({ status: 'opened', number: 1, url: `${EMULATED_ISSUES}/1` });
    expect(await tracker.open(request('e2'))).toEqual({ status: 'opened', number: 2, url: `${EMULATED_ISSUES}/2` });
    expect(tracker.observed().map((issue) => issue.idempotencyKey)).toEqual(['e1', 'e2']);
  });

  it('opens nothing when refused, down or not configured', async () => {
    const tracker = issueTrackerEmulator();
    for (const [scenario, reason] of [['refused', 'tracker refused'], ['down', 'tracker down'], ['not-configured', 'not configured']] as const) {
      tracker.arm(scenario);
      expect(await tracker.open(request(scenario))).toEqual({ status: 'not opened', reason });
    }
    expect(tracker.observed()).toEqual([]);
    expect(() => {
      tracker.arm('flood' as 'opened');
    }).toThrow("no script for 'flood'");
  });

  it('continues from its state through JSON, and reset forgets', async () => {
    const first = emulator.create();
    await first.open(request('e1'));
    first.arm('down');
    const again = emulator.create(JSON.parse(JSON.stringify(emulator.state(first))) as ReturnType<typeof emulator.state>);
    expect(await again.open(request('e2'))).toEqual({ status: 'not opened', reason: 'tracker down' });
    again.arm('opened');
    expect(await again.open(request('e2'))).toMatchObject({ number: 2 });
    again.reset();
    expect(again.observed()).toEqual([]);
  });
});
