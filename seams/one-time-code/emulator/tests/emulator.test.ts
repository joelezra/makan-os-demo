import { afterEach, describe, expect, it, vi } from 'vitest';
import { Phone, personal } from '@makan/contracts';
import { EMULATOR_CODE, emulator, oneTimeCodeEmulator } from '../index.ts';

/**
 * The emulator is the default adapter in every automated test, the CLI's
 * `--emulator` target and `pnpm dev`, so its script is a contract of its own:
 * the code is always 123456 unless a test asks for its own, one answer per
 * idempotency key, every declared scenario.
 */
const phone = personal(Phone).parse('+60123456789');
const other = personal(Phone).parse('+60198765432');
const send = (key: string, to = phone) => ({ to, channel: 'sms' as const, idempotencyKey: key });

describe('one-time code emulator', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('delivers by default, and every code it sends is 123456', async () => {
    expect(EMULATOR_CODE).toBe('123456');
    const emulator = oneTimeCodeEmulator();
    expect(await emulator.send(send('e1'))).toEqual({ status: 'sent', code: '123456' });
    expect(await emulator.send(send('e2', other))).toEqual({ status: 'sent', code: '123456' });
    expect(await emulator.send(send('e3'))).toEqual({ status: 'sent', code: '123456' });
    expect(emulator.lastCodeFor(phone)).toBe('123456');
    expect(emulator.lastCodeFor(other)).toBe('123456');
    expect(emulator.observed()).toEqual([
      { to: phone, channel: 'sms', idempotencyKey: 'e1', code: '123456' },
      { to: other, channel: 'sms', idempotencyKey: 'e2', code: '123456' },
      { to: phone, channel: 'sms', idempotencyKey: 'e3', code: '123456' },
    ]);
  });

  it('a test that needs distinct codes passes its own: called with how many codes were sent before', async () => {
    const emulator = oneTimeCodeEmulator({ code: (sentBefore) => String(200_000 + sentBefore) });
    expect(await emulator.send(send('e1'))).toEqual({ status: 'sent', code: '200000' });
    expect(await emulator.send(send('e1'))).toEqual({ status: 'sent', code: '200000' });
    emulator.arm('gateway-down');
    await emulator.send(send('e2'));
    emulator.arm('delivered');
    expect(await emulator.send(send('e3', other))).toEqual({ status: 'sent', code: '200001' });
  });

  it('answers a repeated idempotency key with the same code and sends nothing new', async () => {
    const emulator = oneTimeCodeEmulator();
    const first = await emulator.send(send('e1'));
    expect(await emulator.send(send('e1'))).toEqual(first);
    expect(emulator.observed()).toHaveLength(1);
  });

  it('gateway-down and number-rejected report not delivered and send nothing', async () => {
    const emulator = oneTimeCodeEmulator();
    emulator.arm('gateway-down');
    expect(await emulator.send(send('e1'))).toEqual({ status: 'not delivered', reason: 'gateway down' });
    emulator.arm('number-rejected');
    expect(await emulator.send(send('e2'))).toEqual({ status: 'not delivered', reason: 'number rejected' });
    expect(emulator.observed()).toEqual([]);
    expect(emulator.lastCodeFor(phone)).toBeUndefined();
  });

  it('delayed resolves after two seconds with a code', async () => {
    vi.useFakeTimers();
    const emulator = oneTimeCodeEmulator();
    emulator.arm('delayed');
    const pending = emulator.send(send('e1'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await pending).toEqual({ status: 'sent', code: '123456' });
  });

  it('a scenario stays armed until re-armed; reset returns to a fresh emulator', async () => {
    const emulator = oneTimeCodeEmulator();
    emulator.arm('gateway-down');
    await emulator.send(send('e1'));
    expect(await emulator.send(send('e2'))).toEqual({ status: 'not delivered', reason: 'gateway down' });
    emulator.arm('delivered');
    await emulator.send(send('e3'));
    emulator.reset();
    expect(emulator.observed()).toEqual([]);
    expect(await emulator.send(send('e3'))).toEqual({ status: 'sent', code: '123456' });
  });

  it('arm refuses a scenario it has no script for, so a drill cannot arm a name the seam does not declare', () => {
    const emulator = oneTimeCodeEmulator();
    expect(() => {
      emulator.arm('power-cut' as 'delivered');
    }).toThrow("the one-time code emulator has no script for 'power-cut'");
  });

  it('state() and a restored emulator continue where the last one stopped: armed scenario, codes, idempotency keys', async () => {
    const first = oneTimeCodeEmulator();
    await first.send(send('e1'));
    first.arm('gateway-down');
    const restored = oneTimeCodeEmulator({ restored: JSON.parse(JSON.stringify(first.state())) as ReturnType<typeof first.state> });
    expect(await restored.send(send('e2'))).toEqual({ status: 'not delivered', reason: 'gateway down' });
    restored.arm('delivered');
    expect(await restored.send(send('e1'))).toEqual({ status: 'sent', code: '123456' });
    expect(await restored.send(send('e3', other))).toEqual({ status: 'sent', code: '123456' });
    expect(restored.lastCodeFor(phone)).toBe('123456');
    expect(restored.observed()).toHaveLength(2);
  });

  it('a restored emulator with its own codes carries on counting from the codes already sent', async () => {
    const code = (sentBefore: number) => String(200_000 + sentBefore);
    const first = oneTimeCodeEmulator({ code });
    await first.send(send('e1'));
    const restored = oneTimeCodeEmulator({ restored: first.state(), code });
    expect(await restored.send(send('e1'))).toEqual({ status: 'sent', code: '200000' });
    expect(await restored.send(send('e2'))).toEqual({ status: 'sent', code: '200001' });
  });

  it('the emulator part creates a fresh emulator, and one that continues from its state() through JSON', async () => {
    const first = emulator.create();
    expect(first.observed()).toEqual([]);
    await first.send(send('e1'));
    const again = emulator.create(JSON.parse(JSON.stringify(emulator.state(first))) as ReturnType<typeof emulator.state>);
    expect(again.lastCodeFor(phone)).toBe('123456');
  });
});
