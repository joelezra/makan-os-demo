import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sen } from '@makan/contracts';
import type { AttemptId, ChargeRequest, ResolveRequest } from '../../port/index.ts';
import { terminalContract, type ContractScenario, type TerminalUnderTest } from '../../port/tests/contract.ts';
import { X990_TIMEOUTS, x990Terminal, type LineOpen, type TerminalLine, type X990Timeouts } from '../x990-usb.ts';
import { answer, cardApproved, walletApproved, type AnswerFields } from '../../port/tests/contract.ts';

/**
 * The X990 adapter on a scripted USB line: a fake terminal that reads each
 * request frame and answers with the frames the outlet's X990 sent (test-log.md,
 * 15 and 18 Nov). A restart drops every listener of the old adapter, as the app
 * process dying does, so the new adapter has only the bytes on the line.
 */

interface Request {
  readonly command: string;
  readonly amount: number;
  readonly invoice: string;
  readonly cashier: string;
}

const requestOf = (frame: Uint8Array): Request => {
  const text = String.fromCharCode(...frame.subarray(1, 26));
  return { command: text.slice(0, 3), amount: Number(text.slice(3, 15)), invoice: text.slice(15, 21), cashier: text.slice(21, 25) };
};

/** The outlet's X990 at the end of a USB cable the test plugs, unplugs and talks over. */
function fakeX990() {
  const onBytes = new Set<(chunk: Uint8Array) => void>();
  const onClosed = new Set<() => void>();
  let plugged = true;
  let isOpen = false;
  let scenario: ContractScenario = 'approve';
  /** The terminal answers nothing at all: a void left on its Confirm screen, a settlement still running. */
  let silent = false;
  let staffFinishes = false;
  let counter = 0;
  const written: Request[] = [];
  const sales = new Map<string, AnswerFields>();
  const late: Uint8Array[] = [];
  /** How the next write goes: how many bytes it takes, or 'fails'. */
  let nextWrite: ((frame: Uint8Array) => number | 'fails') | undefined;
  let hanging: Promise<void> | undefined;

  const say = (bytes: Uint8Array) => {
    if (isOpen) for (const listener of [...onBytes]) listener(bytes);
  };
  const approve = (request: Request, payer: AnswerFields) => {
    counter += 1;
    const invoice = String(counter).padStart(6, '0');
    const fields: AnswerFields = { ...payer, gross: request.amount, net: request.amount, invoice, trace: invoice, cashier: request.cashier };
    sales.set(invoice, fields);
    return answer(fields);
  };
  const ended = (request: Request, command: string, code: string) => answer({ command, code, gross: request.amount, invoice: request.invoice, cashier: request.cashier });
  const replyTo = (request: Request): Uint8Array | undefined => {
    if (silent) return undefined;
    if (request.command === '022') {
      const sold = sales.get(request.invoice);
      if (!staffFinishes || sold === undefined) return ended(request, '023', 'CT');
      staffFinishes = false;
      return answer({ ...sold, command: '023', cashier: request.cashier });
    }
    if (request.command === '050') return answer({ command: '051', cashier: request.cashier });
    switch (scenario) {
      case 'approve':
        return approve(request, cardApproved);
      case 'wallet-approve':
        return approve(request, walletApproved);
      case 'decline':
        return ended(request, '021', '05');
      case 'card-not-presented':
        return ended(request, '021', 'CT');
      case 'terminal-offline':
        return ended(request, '021', 'BT');
      case 'check-digit-rejected':
        return ended(request, '021', 'CD');
      case 'late-answer':
        late.push(approve(request, cardApproved));
        return undefined;
      case 'timeout':
      case 'cable-unplugged-before':
        return undefined;
    }
  };

  const line: TerminalLine = {
    open(): Promise<LineOpen> {
      isOpen = plugged;
      return Promise.resolve(plugged ? 'open' : 'absent');
    },
    write(frame) {
      if (!isOpen) return Promise.reject(new Error('line closed'));
      const request = requestOf(frame);
      written.push(request);
      const taken = nextWrite?.(frame) ?? frame.length;
      nextWrite = undefined;
      if (taken === 'fails') return Promise.reject(new Error('bulk write failed'));
      if (hanging !== undefined) {
        const until = hanging;
        hanging = undefined;
        return until.then(() => taken);
      }
      if (taken === frame.length) {
        const reply = replyTo(request);
        if (reply !== undefined)
          queueMicrotask(() => {
            say(reply);
          });
      }
      return Promise.resolve(taken);
    },
    onBytes(listener) {
      onBytes.add(listener);
      return () => onBytes.delete(listener);
    },
    onClosed(listener) {
      onClosed.add(listener);
      return () => onClosed.delete(listener);
    },
  };

  return {
    line,
    written,
    say,
    arm(next: ContractScenario) {
      scenario = next;
      if (next === 'cable-unplugged-before') this.unplug();
    },
    staffFinishVoid() {
      staffFinishes = true;
    },
    silence() {
      silent = true;
    },
    nextWrite(how: (frame: Uint8Array) => number | 'fails') {
      nextWrite = how;
    },
    /** The next write hangs in the USB stack until the returned call finishes it, taking every byte. */
    hangNextWrite() {
      let finish: () => void = () => undefined;
      hanging = new Promise<void>((done) => (finish = done));
      return () => {
        finish();
      };
    },
    /** The answers the terminal sent after the station stopped waiting: on the line by the time `resolve` runs (its first backoff is 5 s). */
    sendLate() {
      for (const frame of late.splice(0)) say(frame);
    },
    unplug() {
      plugged = false;
      isOpen = false;
      for (const listener of [...onClosed]) listener();
    },
    plug() {
      plugged = true;
    },
    /** The app process dies: its listeners go, and the line closes with it. */
    die() {
      onBytes.clear();
      onClosed.clear();
      isOpen = false;
    },
  };
}

type FakeX990 = ReturnType<typeof fakeX990>;

const underTest = (fake: FakeX990, options: X990Timeouts): TerminalUnderTest => {
  const adapter = x990Terminal(fake.line, options);
  return {
    terminal: {
      ...adapter,
      resolve(request) {
        fake.sendLate();
        return adapter.resolve(request);
      },
    },
    arm: (scenario) => {
      fake.arm(scenario);
    },
    staffFinishVoid: () => {
      fake.staffFinishVoid();
    },
    writes: () => fake.written.length,
    restart: () => {
      fake.die();
      return underTest(fake, options);
    },
  };
};

terminalContract('X990 on a scripted USB line', () => underTest(fakeX990(), { sale: 20, void: 20, settlement: 20 }));

const RAIL_MS = X990_TIMEOUTS.sale;
const LIVE = X990_TIMEOUTS;
const sale = (attempt: string, amount: number, echoTag: string): ChargeRequest => ({ attemptId: attempt as AttemptId, amount: sen(amount), echoTag });
const lost = (attempt: string, amount: number, echoTag: string): ResolveRequest => ({ attemptId: attempt as AttemptId, amount: sen(amount), echoTag });
const approvalFor = (echoTag: string, amount: number, invoice = '000004') => answer({ ...cardApproved, gross: amount, net: amount, cashier: echoTag, invoice, trace: invoice });
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('X990 adapter on its USB line', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A charge the terminal never answers: unresolved at the rail timeout. */
  const unanswered = async (fake: FakeX990, terminal: ReturnType<typeof x990Terminal>, request: ChargeRequest) => {
    fake.arm('timeout');
    const pending = terminal.charge(request);
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    expect(await pending).toEqual({ outcome: 'unresolved', why: 'no answer' });
  };

  it("leaves a buffered answer carrying another attempt's echo tag unbound, after a restart that keeps nothing", async () => {
    const fake = fakeX990();
    await unanswered(fake, x990Terminal(fake.line, LIVE), sale('a1', 900, 'A1B2'));
    fake.die();
    const after = x990Terminal(fake.line, LIVE);
    await settle();
    fake.say(approvalFor('A1B2', 900));
    expect(await after.resolve(lost('a2', 900, 'Z9Z9'))).toEqual({ outcome: 'unresolved', why: 'station restarted' });
    expect(await after.resolve(lost('a1', 900, 'A1B2'))).toMatchObject({ outcome: 'approved', approval: { requested: 900, gross: 900 } });
  });

  it('binds a late answer for another amount too, as approved with both amounts, so the decider declines and voids it (T10, G54)', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    fake.say(approvalFor('A1B2', 800));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toMatchObject({ outcome: 'approved', approval: { requested: 900, gross: 800, terminalInvoice: '000004' } });
  });

  it("leaves a late answer that came after a later sale on the same echo tag to that sale: never bound to two attempts (G54 review)", async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    await unanswered(fake, terminal, sale('a2', 800, 'A1B2'));
    fake.say(approvalFor('A1B2', 800));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    expect(await terminal.resolve(lost('a2', 800, 'A1B2'))).toMatchObject({ outcome: 'approved', approval: { requested: 800, gross: 800 } });
  });

  it('leaves an answer heard before the attempt was written unbound, though its tag and amount are the same', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await settle();
    fake.say(approvalFor('A1B2', 900));
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
  });

  it('binds the same answer heard twice, and leaves two different answers with one tag unbound', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    fake.say(approvalFor('A1B2', 900));
    fake.say(approvalFor('A1B2', 900));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toMatchObject({ outcome: 'approved' });
    fake.say(approvalFor('A1B2', 900, '000009'));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
  });

  it("keeps a sale's own answer, so the station that could not record it hears it again, never by a second sale (G53)", async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('approve');
    const charged = await terminal.charge(sale('a1', 900, 'A1B2'));
    expect(charged).toMatchObject({ outcome: 'approved' });
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual(charged);
    expect(fake.written.filter((request) => request.command === '020')).toHaveLength(1);
  });

  it("keeps a sale's own answer by its attempt, whatever its gross: a partial approval heard again still reaches the decider's void rule (G53 review)", async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('timeout');
    const pending = terminal.charge(sale('a1', 900, 'A1B2'));
    await settle();
    fake.say(approvalFor('A1B2', 850));
    const charged = await pending;
    expect(charged).toMatchObject({ outcome: 'approved', approval: { gross: 850 } });
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual(charged);
  });

  it("keeps a sale's own answer past any number of other answers on the line (G53 review)", async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('approve');
    const charged = await terminal.charge(sale('a1', 900, 'A1B2'));
    for (let i = 0; i < 40; i += 1) fake.say(approvalFor(`Z${String(i).padStart(3, '0')}`, 500, String(100 + i).padStart(6, '0')));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual(charged);
  });

  it("never hands one attempt another attempt's own answer, even on the same echo tag and amount (G53 review)", async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('timeout');
    const first = terminal.charge(sale('a1', 900, 'A1B2'));
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    expect(await first).toMatchObject({ outcome: 'unresolved' });
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    fake.arm('approve');
    expect(await terminal.charge(sale('a2', 900, 'A1B2'))).toMatchObject({ outcome: 'approved' });
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
  });

  it("passes over a sale's own CT or BT for the final answer heard after it: a wallet or the bank that finished late (G55 with G53)", async () => {
    for (const code of ['CT', 'BT']) {
      const fake = fakeX990();
      const terminal = x990Terminal(fake.line, LIVE);
      fake.arm('timeout');
      const pending = terminal.charge(sale('a1', 900, 'A1B2'));
      await settle();
      fake.say(answer({ ...walletApproved, code, gross: 900, net: 0, invoice: '000004', trace: '000004', cashier: 'A1B2' }));
      expect(await pending).toMatchObject({ outcome: 'unresolved' });
      expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toMatchObject({ outcome: 'unresolved' });
      fake.say(answer({ ...walletApproved, gross: 900, net: 0, invoice: '000004', trace: '000004', cashier: 'A1B2' }));
      expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toMatchObject({ outcome: 'approved', approval: { gross: 900 } });
    }
  });

  it('keeps a BT and the approval after it on the same invoice and trace as two answers (G55)', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('timeout');
    const first = terminal.charge(sale('a1', 900, 'A1B2'));
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    expect(await first).toMatchObject({ outcome: 'unresolved' });
    fake.say(answer({ ...walletApproved, code: 'BT', gross: 900, net: 0, invoice: '000004', trace: '000004', cashier: 'A1B2' }));
    fake.say(approvalFor('A1B2', 900));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toMatchObject({ outcome: 'approved', approval: { gross: 900 } });
  });

  it('refuses a request while its own is still out: not sent, terminal busy, nothing written', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('timeout');
    const first = terminal.charge(sale('a1', 900, 'A1B2'));
    await settle();
    expect(await terminal.charge(sale('a2', 500, 'C3D4'))).toEqual({ outcome: 'not sent', why: 'terminal busy' });
    expect(await terminal.closeBatch()).toEqual({ outcome: 'not sent', why: 'terminal busy' });
    expect(fake.written).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    await first;
  });

  it('tells the station the sale reached the terminal once the line took the whole frame, and never for a short write', async () => {
    const fake = fakeX990();
    fake.arm('timeout');
    const reached = vi.fn();
    const pending = x990Terminal(fake.line, LIVE).charge({ ...sale('a1', 900, 'A1B2'), sent: reached });
    await settle();
    expect(reached).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    await pending;
    const short = fakeX990();
    short.nextWrite((frame) => frame.length - 10);
    const shortReached = vi.fn();
    expect(await x990Terminal(short.line, LIVE).charge({ ...sale('a1', 900, 'A1B2'), sent: shortReached })).toEqual({ outcome: 'unresolved', why: 'link lost after send' });
    expect(shortReached).not.toHaveBeenCalled();
  });

  it('never tells the station the sale reached the terminal for a write that finishes after the wait ended, a line that would not open, or a write the stack rejected', async () => {
    const late = fakeX990();
    late.arm('timeout');
    const finish = late.hangNextWrite();
    const lateReached = vi.fn();
    const pending = x990Terminal(late.line, LIVE).charge({ ...sale('a1', 900, 'A1B2'), sent: lateReached });
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    expect(await pending).toEqual({ outcome: 'unresolved', why: 'link lost after send' });
    finish();
    await settle();
    expect(lateReached).not.toHaveBeenCalled();
    const absent = fakeX990();
    absent.unplug();
    const absentReached = vi.fn();
    const notOpened = x990Terminal(absent.line, LIVE).charge({ ...sale('a2', 900, 'C3D4'), sent: absentReached });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await notOpened).toEqual({ outcome: 'not sent', why: 'link down' });
    expect(absentReached).not.toHaveBeenCalled();
    const rejected = fakeX990();
    rejected.nextWrite(() => 'fails');
    const rejectedReached = vi.fn();
    expect(await x990Terminal(rejected.line, LIVE).charge({ ...sale('a3', 900, 'E5F6'), sent: rejectedReached })).toEqual({ outcome: 'unresolved', why: 'link lost after send' });
    expect(rejectedReached).not.toHaveBeenCalled();
  });

  it('a CT or a BT the terminal sends after the sale wait passed is what resolve hears: no card is a decline, the bank not answering stays unresolved', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    fake.say(answer({ code: 'CT', gross: 900, cashier: 'A1B2' }));
    await settle();
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual({ outcome: 'declined', decline: { kind: 'nothing presented', presented: undefined } });
    const bank = fakeX990();
    const busy = x990Terminal(bank.line, LIVE);
    await unanswered(bank, busy, sale('a2', 900, 'C3D4'));
    bank.say(answer({ code: 'BT', gross: 900, cashier: 'C3D4' }));
    await settle();
    expect(await busy.resolve(lost('a2', 900, 'C3D4'))).toEqual({ outcome: 'unresolved', why: 'bank timeout' });
  });

  it('calls a short write or a failed one link lost after send, never not sent', async () => {
    const fake = fakeX990();
    fake.nextWrite((frame) => frame.length - 10);
    expect(await x990Terminal(fake.line, LIVE).charge(sale('a1', 900, 'A1B2'))).toEqual({ outcome: 'unresolved', why: 'link lost after send' });
    const failing = fakeX990();
    failing.nextWrite(() => 'fails');
    expect(await x990Terminal(failing.line, LIVE).charge(sale('a1', 900, 'A1B2'))).toEqual({ outcome: 'unresolved', why: 'link lost after send' });
  });

  it('ends a USB open that hangs as link down within 5 s, inside every effect deadline, and never writes for that call once the open completes (G65)', async () => {
    const fake = fakeX990();
    let release: (() => void) | undefined;
    const line: TerminalLine = {
      ...fake.line,
      open: () =>
        new Promise((resolve) => {
          release = () => {
            void fake.line.open().then(resolve);
          };
        }),
    };
    const terminal = x990Terminal(line, LIVE);
    fake.arm('approve');
    const answered: unknown[] = [];
    void terminal.charge(sale('a1', 900, 'A1B2')).then((charged) => answered.push(charged));
    void terminal.resolve(lost('a0', 900, 'Z9Z9')).then((heard) => answered.push(heard));
    void terminal.probe().then((probed) => answered.push(probed));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(answered).toEqual([{ outcome: 'not sent', why: 'link down' }, { outcome: 'unresolved', why: 'station restarted' }, { reachable: false, why: 'port will not open' }]);
    release?.();
    await settle();
    expect(fake.written).toEqual([]);
    expect(await terminal.charge(sale('a2', 900, 'C3D4'))).toMatchObject({ outcome: 'approved' });
  });

  it('calls a write that never completes link lost after send at the sale wait, and holds the terminal for it (G65)', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal({ ...fake.line, write: () => new Promise<number>(() => undefined) }, LIVE);
    const pending = terminal.charge(sale('a1', 900, 'A1B2'));
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    expect(await pending).toEqual({ outcome: 'unresolved', why: 'link lost after send' });
    expect(await terminal.charge(sale('a2', 500, 'C3D4'))).toEqual({ outcome: 'not sent', why: 'terminal busy' });
  });

  it('probes the terminal unreachable (write stuck) while a write has run past 10 s, and reachable again once it ends (G65)', async () => {
    const fake = fakeX990();
    let finish: (() => void) | undefined;
    const terminal = x990Terminal({ ...fake.line, write: (frame) => new Promise<number>((resolve) => (finish = () => { resolve(frame.length); })) }, LIVE);
    void terminal.charge(sale('a1', 900, 'A1B2'));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(await terminal.probe()).toEqual({ reachable: true });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await terminal.probe()).toEqual({ reachable: false, why: 'write stuck' });
    finish?.();
    await settle();
    expect(await terminal.probe()).toEqual({ reachable: true });
  });

  it('holds the terminal busy after a request it never answered: every write refused until its answer is heard', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    fake.arm('approve');
    expect(await terminal.charge(sale('a2', 500, 'C3D4'))).toEqual({ outcome: 'not sent', why: 'terminal busy' });
    expect(await terminal.closeBatch()).toEqual({ outcome: 'not sent', why: 'terminal busy' });
    expect(await terminal.void({ attemptId: 'v1' as AttemptId, terminalInvoice: '000004', amount: sen(900), echoTag: 'V1V2' })).toEqual({ outcome: 'not sent', why: 'terminal busy' });
    expect(fake.written).toHaveLength(1);
    fake.say(answer({ code: 'CT', gross: 900, cashier: 'A1B2' }));
    expect(await terminal.charge(sale('a2', 500, 'C3D4'))).toMatchObject({ outcome: 'approved' });
  });

  it('holds it for one more rail timeout at most when that answer never comes', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    fake.arm('approve');
    await vi.advanceTimersByTimeAsync(RAIL_MS - 1);
    expect(await terminal.charge(sale('a2', 500, 'C3D4'))).toEqual({ outcome: 'not sent', why: 'terminal busy' });
    await vi.advanceTimersByTimeAsync(1);
    expect(await terminal.charge(sale('a2', 500, 'C3D4'))).toMatchObject({ outcome: 'approved' });
  });

  it('waits out a stray unreadable frame: its own answer that follows still binds', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('timeout');
    const pending = terminal.charge(sale('a1', 900, 'A1B2'));
    await settle();
    fake.say(answer({ ...cardApproved, card: '4111111111110000', cashier: 'Q9Q9' }));
    fake.say(approvalFor('A1B2', 900));
    expect(await pending).toMatchObject({ outcome: 'approved', approval: { gross: 900 } });
  });

  it('waits 300 s for a settlement, and a late one is reported by the next close without writing again', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.silence();
    const first = terminal.closeBatch();
    await vi.advanceTimersByTimeAsync(200_000);
    fake.say(answer({ command: '051', cashier: 'STLM' }));
    expect(await first).toMatchObject({ outcome: 'closed' });
    const second = terminal.closeBatch();
    await vi.advanceTimersByTimeAsync(X990_TIMEOUTS.settlement);
    expect(await second).toEqual({ outcome: 'unresolved', why: 'no answer' });
    fake.say(answer({ command: '051', cashier: 'STLM', trace: '000002' }));
    expect(await terminal.closeBatch()).toMatchObject({ outcome: 'closed' });
    expect(fake.written).toHaveLength(2);
    void terminal.closeBatch();
    await settle();
    expect(fake.written).toHaveLength(3);
  });

  it('waits 180 s for a void and binds only an answer naming its invoice', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.silence();
    const pending = terminal.void({ attemptId: 'v1' as AttemptId, terminalInvoice: '000004', amount: sen(900), echoTag: 'V1V2' });
    await vi.advanceTimersByTimeAsync(170_000);
    fake.say(answer({ command: '023', code: 'CT', gross: 900, invoice: '000003', cashier: 'V1V2' }));
    await vi.advanceTimersByTimeAsync(5_000);
    fake.say(answer({ ...cardApproved, command: '023', gross: 900, net: 900, invoice: '000004', trace: '000004', cashier: 'V1V2' }));
    expect(await pending).toMatchObject({ outcome: 'voided', terminalInvoice: '000004', gross: 900 });
  });

  it('binds a void the terminal ended with no invoice (000000) on its tag alone when it voided nothing, never when it says voided', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.silence();
    const request = { attemptId: 'v1' as AttemptId, terminalInvoice: '000004', amount: sen(900), echoTag: 'V1V2' };
    const ended = terminal.void(request);
    await settle();
    fake.say(answer({ command: '023', code: 'CT', gross: 900, invoice: '000000', cashier: 'V1V2' }));
    expect(await ended).toEqual({ outcome: 'not finished' });
    const said = fakeX990();
    const saidVoided = x990Terminal(said.line, LIVE);
    said.silence();
    const pending = saidVoided.void(request);
    await settle();
    said.say(answer({ ...cardApproved, command: '023', gross: 900, net: 900, invoice: '000000', cashier: 'V1V2' }));
    await vi.advanceTimersByTimeAsync(X990_TIMEOUTS.void);
    expect(await pending).toEqual({ outcome: 'unresolved', why: 'no answer' });
  });

  it("reports a late settlement answer only within 10 minutes of its close's write: a later close writes again", async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.silence();
    const first = terminal.closeBatch();
    await vi.advanceTimersByTimeAsync(X990_TIMEOUTS.settlement);
    expect(await first).toEqual({ outcome: 'unresolved', why: 'no answer' });
    fake.say(answer({ command: '051', cashier: 'STLM' }));
    // The next business day's close.
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    void terminal.closeBatch();
    await settle();
    expect(fake.written).toHaveLength(2);
  });

  it('forgets a sale and its answer an hour on, long past any ask about it, so an always-on kiosk keeps a bounded memory; a recent sale still binds (G66)', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    fake.say(approvalFor('A1B2', 900));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toMatchObject({ outcome: 'approved' });
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    await unanswered(fake, terminal, sale('a2', 500, 'C3D4'));
    fake.say(approvalFor('C3D4', 500, '000005'));
    expect(await terminal.resolve(lost('a2', 500, 'C3D4'))).toMatchObject({ outcome: 'approved', approval: { gross: 500 } });
    // Its write is still remembered (a day from the last ask), its late answer is not.
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
  });

  it("keeps a sale's own answer while the station still asks about it, past the hour (a disk full for hours), and forgets it a day after the last ask (G66 with G53)", async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('approve');
    const charged = await terminal.charge(sale('a1', 900, 'A1B2'));
    for (let hour = 0; hour < 5; hour += 1) {
      await vi.advanceTimersByTimeAsync(50 * 60_000);
      expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual(charged);
    }
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000 + 1);
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toEqual({ outcome: 'unresolved', why: 'station restarted' });
  });

  it('a write the USB line has not finished keeps the terminal busy past the hold: the frame may still reach it (G65)', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    const finish = fake.hangNextWrite();
    const first = terminal.charge(sale('a1', 900, 'A1B2'));
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    expect(await first).toEqual({ outcome: 'unresolved', why: 'link lost after send' });
    await vi.advanceTimersByTimeAsync(RAIL_MS + 1);
    expect(await terminal.charge(sale('a2', 500, 'C3D4'))).toEqual({ outcome: 'not sent', why: 'terminal busy' });
    finish();
    await settle();
    fake.arm('approve');
    expect(await terminal.charge(sale('a3', 500, 'E5F6'))).toMatchObject({ outcome: 'approved' });
  });

  it('times the hold on a monotonic clock: the kiosk clock jumping forward does not free the terminal early', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await unanswered(fake, terminal, sale('a1', 900, 'A1B2'));
    vi.setSystemTime(Date.now() + 60 * 60 * 1000);
    expect(await terminal.charge(sale('a2', 500, 'C3D4'))).toEqual({ outcome: 'not sent', why: 'terminal busy' });
  });

  it('reports a void answer that came after its wait by the next void, once, without writing again', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.silence();
    const request = { attemptId: 'v1' as AttemptId, terminalInvoice: '000004', amount: sen(900), echoTag: 'V1V2' };
    const pending = terminal.void(request);
    await vi.advanceTimersByTimeAsync(X990_TIMEOUTS.void);
    expect(await pending).toEqual({ outcome: 'unresolved', why: 'no answer' });
    fake.say(answer({ ...cardApproved, command: '023', gross: 900, net: 900, invoice: '000004', trace: '000004', cashier: 'V1V2' }));
    expect(await terminal.void(request)).toMatchObject({ outcome: 'voided', terminalInvoice: '000004', gross: 900 });
    expect(fake.written).toHaveLength(1);
    void terminal.void(request);
    await settle();
    expect(fake.written).toHaveLength(2);
  });

  it('hears a void answer that came after its wait without writing the void again, and again until it is recorded; nothing heard stays unresolved (G58)', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.silence();
    const request = { attemptId: 'v1' as AttemptId, terminalInvoice: '000004', amount: sen(900), echoTag: 'V1V2' };
    const pending = terminal.void(request);
    await vi.advanceTimersByTimeAsync(X990_TIMEOUTS.void);
    expect(await pending).toEqual({ outcome: 'unresolved', why: 'no answer' });
    expect(await terminal.hearVoid(request)).toEqual({ outcome: 'unresolved', why: 'no answer' });
    fake.say(answer({ ...cardApproved, command: '023', gross: 900, net: 900, invoice: '000004', trace: '000004', cashier: 'V1V2' }));
    expect(await terminal.hearVoid(request)).toMatchObject({ outcome: 'voided', terminalInvoice: '000004', gross: 900 });
    // A record that failed hears it again; the decider takes a late void once.
    expect(await terminal.hearVoid(request)).toMatchObject({ outcome: 'voided', terminalInvoice: '000004', gross: 900 });
    expect(fake.written).toHaveLength(1);
  });

  it('takes a line whose open throws as one that will not open: link down, port will not open, and it keeps trying', async () => {
    const fake = fakeX990();
    let opens = 0;
    let throws = true;
    const line: TerminalLine = {
      ...fake.line,
      open() {
        opens += 1;
        return throws ? Promise.reject(new Error('no react context')) : fake.line.open();
      },
    };
    const terminal = x990Terminal(line, LIVE);
    expect(await terminal.charge(sale('a1', 900, 'A1B2'))).toEqual({ outcome: 'not sent', why: 'link down' });
    expect(await terminal.probe()).toEqual({ reachable: false, why: 'port will not open' });
    expect(fake.written).toEqual([]);
    const tried = opens;
    throws = false;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await terminal.probe()).toEqual({ reachable: true });
    expect(opens).toBe(tried + 1);
  });

  it('a cable pulled mid-wait is link lost after send; replugged, the line opens again and the late approval binds', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('timeout');
    const pending = terminal.charge(sale('a1', 900, 'A1B2'));
    await vi.advanceTimersByTimeAsync(20_000);
    fake.unplug();
    expect(await pending).toEqual({ outcome: 'unresolved', why: 'link lost after send' });
    await vi.advanceTimersByTimeAsync(10_000);
    fake.plug();
    await vi.advanceTimersByTimeAsync(2_000);
    fake.say(approvalFor('A1B2', 900));
    expect(await terminal.resolve(lost('a1', 900, 'A1B2'))).toMatchObject({ outcome: 'approved', approval: { gross: 900 } });
  });

  it('drops a fragment held past the rail timeout, so it never turns a later lost answer into an unreadable one', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    await settle();
    const broken = approvalFor('Q9Q9', 500);
    broken[100] = (broken[100] ?? 0) ^ 0x01;
    fake.say(broken);
    await vi.advanceTimersByTimeAsync(RAIL_MS + 1);
    fake.arm('timeout');
    const pending = terminal.charge(sale('a1', 900, 'A1B2'));
    await settle();
    fake.say(approvalFor('Z9Z9', 500, '000002'));
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    expect(await pending).toEqual({ outcome: 'unresolved', why: 'no answer' });
  });

  it('calls an answer with an unmasked card number answer unreadable, and keeps no digits of it', async () => {
    const fake = fakeX990();
    const terminal = x990Terminal(fake.line, LIVE);
    fake.arm('timeout');
    const pending = terminal.charge(sale('a1', 900, 'A1B2'));
    await settle();
    fake.say(answer({ ...cardApproved, card: '4111111111110000', gross: 900, net: 900, cashier: 'A1B2' }));
    await vi.advanceTimersByTimeAsync(RAIL_MS);
    const got = await pending;
    expect(got).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
    expect(JSON.stringify(got)).not.toMatch(/\d{13}/);
  });

  it('declares the GHL rail on the X990, live: no status query, link-only probe, no refund over ECR', async () => {
    const terminal = x990Terminal(fakeX990().line);
    await expect(terminal.refund({ refundId: 'r1', amount: sen(900), echoTag: 'R1R2' })).rejects.toThrow('the X990 has no refund over ECR');
    expect(terminal.declared).toMatchObject({
      railBrand: 'ghl-ecr-1.0.17',
      mode: 'live',
      railTimeoutMs: 90_000,
      // The terminal's own Present Card countdown (60 s on its screen, 18 Nov): the kiosk's countdown never outlasts it.
      cardWaitMs: 60_000,
      capabilities: { statusQuery: false, probe: 'link only', refund: 'none', storeAndForward: false },
    });
  });
});
