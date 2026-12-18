import { describe, expect, it, vi } from 'vitest';
import type { PrintDocument } from '../../port/index.ts';
import { printerContract } from '../../port/tests/contract.ts';
import { device } from '../index.ts';
import { escposUsbPrinter, type LineOpen, type PrinterLine } from '../usb-printer.ts';
import { STATUS_REPLIES, type PrinterState } from './zy-80-replies.ts';

const DLE_EOT = [0x10, 0x04];

const usbSerial = vi.hoisted(() => vi.fn<typeof import('@makan/hardware-android').usbSerial>());
vi.mock('@makan/hardware-android', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@makan/hardware-android')>();
  usbSerial.mockImplementation(actual.usbSerial);
  return { ...actual, usbSerial };
});

function fakePrinter() {
  const onBytes = new Set<(chunk: Uint8Array) => void>();
  const onClosed = new Set<() => void>();
  let plugged = true;
  let isOpen = false;
  let state: PrinterState | Readonly<Partial<Record<number, number>>> = 'ready';
  let documents = 0;
  let documentMs = 0;
  let documentsFail = false;
  const writes: Uint8Array[] = [];
  const line: PrinterLine = {
    open: (): Promise<LineOpen> => {
      isOpen = plugged;
      return Promise.resolve(plugged ? 'open' : 'absent');
    },
    write(bytes) {
      if (!isOpen) return Promise.reject(new Error('USB write failed or the line is not open'));
      writes.push(bytes);
      const [first, second, n] = bytes;
      if (first === DLE_EOT[0] && second === DLE_EOT[1] && n !== undefined) {
        const reply = (typeof state === 'string' ? STATUS_REPLIES[state] : state)[n];
        if (reply !== undefined) queueMicrotask(() => { for (const listener of onBytes) listener(Uint8Array.of(reply)); });
        return Promise.resolve(bytes.length);
      }
      const starts = first === 0x1b && second === 0x40;
      const taken = () => {
        if (documentsFail) throw new Error('USB write failed or the line is not open');
        if (starts) documents += 1;
        return bytes.length;
      };
      return new Promise((resolve) => setTimeout(resolve, documentMs)).then(taken);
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
    put(next: PrinterState | Readonly<Partial<Record<number, number>>>) {
      state = next;
    },
    unplug() {
      plugged = false;
      if (isOpen) {
        isOpen = false;
        for (const listener of onClosed) listener();
      }
    },
    plug() {
      plugged = true;
    },
    slow(ms: number) {
      documentMs = ms;
    },
    failDocuments(fail: boolean) {
      documentsFail = fail;
    },
    documents: () => documents,
    writes,
  };
}

const TIMING = { statusMs: 50 };

printerContract('the ESC/POS USB printer on a scripted Printer-80', () => {
  const fake = fakePrinter();
  const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
  const keys: string[] = [];
  return {
    printer: {
      answers: printer.answers,
      async print(document, key) {
        const before = fake.documents();
        const outcome = await printer.print(document, key);
        if (fake.documents() > before) keys.push(key);
        return outcome;
      },
      probe: () => printer.probe(),
    },
    arm(scenario) {
      if (scenario === 'offline') fake.unplug();
      else {
        fake.plug();
        fake.put('ready');
      }
    },
    printed: () => keys,
  };
});

const receipt: PrintDocument = { kind: 'receipt', trading: 'live', lines: [{ kind: 'pair', left: 'Total', right: 'RM34.00' }] };

describe('escposUsbPrinter', () => {
  it('a print that takes 6 s, retried at 5.2 s by the effect runner that gave up waiting, sends one document and answers printed to both', async () => {
    vi.useFakeTimers();
    try {
      const fake = fakePrinter();
      const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
      fake.slow(6_000);
      const first = printer.print(receipt, 'k');
      await vi.advanceTimersByTimeAsync(5_200);
      const retry = printer.print(receipt, 'k');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await first).toBe('printed');
      expect(await retry).toBe('printed');
      expect(fake.documents()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a retry that joined a print whose send then fails answers offline with it, leaves the key unprinted, and a later retry prints once', async () => {
    vi.useFakeTimers();
    try {
      const fake = fakePrinter();
      const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
      fake.slow(6_000);
      fake.failDocuments(true);
      const first = printer.print(receipt, 'k');
      await vi.advanceTimersByTimeAsync(5_200);
      const joined = printer.print(receipt, 'k');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await first).toBe('offline');
      expect(await joined).toBe('offline');
      expect(fake.documents()).toBe(0);
      fake.failDocuments(false);
      const later = printer.print(receipt, 'k');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await later).toBe('printed');
      expect(fake.documents()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('two receipts asked at once print once each, the first asked first, never mixed on the wire', async () => {
    vi.useFakeTimers();
    try {
      const fake = fakePrinter();
      const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
      fake.slow(2_000);
      const one = (name: string): PrintDocument => ({ kind: 'receipt', trading: 'live', lines: [{ kind: 'text', text: `Receipt ${name}`, size: 'normal' }] });
      const a = printer.print(one('A'), 'a');
      const b = printer.print(one('B'), 'b');
      await vi.advanceTimersByTimeAsync(10_000);
      expect([await a, await b]).toEqual(['printed', 'printed']);
      expect(fake.documents()).toBe(2);
      const sent = fake.writes.filter((write) => !(write[0] === 0x10 && write[1] === 0x04)).map((write) => String.fromCharCode(...write));
      expect(sent.map((document) => /Receipt (\w)/.exec(document)?.[1])).toEqual(['A', 'B']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a probe asked while a long document prints waits for it: no status request lands between the document\'s writes', async () => {
    vi.useFakeTimers();
    try {
      const fake = fakePrinter();
      const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
      fake.slow(1_000);
      const long: PrintDocument = { kind: 'receipt', trading: 'live', lines: Array.from({ length: 200 }, (_, i) => ({ kind: 'pair', left: `Line ${String(i)}`, right: 'RM1.00' }) as const) };
      const print = printer.print(long, 'long');
      await vi.advanceTimersByTimeAsync(500);
      const probe = printer.probe();
      await vi.advanceTimersByTimeAsync(20_000);
      expect([await print, await probe]).toEqual(['printed', 'printed']);
      const isStatus = (write: Uint8Array) => write[0] === 0x10 && write[1] === 0x04;
      const first = fake.writes.findIndex((write) => !isStatus(write));
      const last = fake.writes.findLastIndex((write) => !isStatus(write));
      expect(last - first).toBeGreaterThan(0);
      expect(fake.writes.slice(first, last + 1).filter(isStatus)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a key that printed answers printed again with the cover open now, and sends nothing', async () => {
    const fake = fakePrinter();
    const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
    expect(await printer.print(receipt, 'k')).toBe('printed');
    fake.put('cover open');
    expect(await printer.print(receipt, 'k')).toBe('printed');
    expect(fake.documents()).toBe(1);
  });

  it('a cover left open prints nothing and answers offline, then prints once it is shut', async () => {
    const fake = fakePrinter();
    const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
    fake.put('cover open');
    expect(await printer.print(receipt, 'k')).toBe('offline');
    expect(fake.documents()).toBe(0);
    fake.put('ready');
    expect(await printer.print(receipt, 'k')).toBe('printed');
    expect(fake.documents()).toBe(1);
  });

  it('just after its cover shuts the printer is still offline with no cause set, and nothing prints until it is ready', async () => {
    const fake = fakePrinter();
    const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
    fake.put('recovering');
    expect(await printer.print(receipt, 'k')).toBe('offline');
    expect(fake.documents()).toBe(0);
    fake.put('ready');
    expect(await printer.print(receipt, 'k')).toBe('printed');
  });

  it('a pulled cable answers offline, and the replugged printer prints again with no restart', async () => {
    const fake = fakePrinter();
    const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
    expect(await printer.print(receipt, 'a')).toBe('printed');
    fake.unplug();
    expect(await printer.print(receipt, 'b')).toBe('offline');
    fake.plug();
    expect(await printer.print(receipt, 'b')).toBe('printed');
    expect(fake.documents()).toBe(2);
  });

  it('a status reply never seen on the Printer-80 answers offline and prints nothing, never a guessed paper state', async () => {
    const fake = fakePrinter();
    const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
    fake.put({ 1: 0x16, 2: 0x12, 4: 0xff });
    expect(await printer.print(receipt, 'k')).toBe('offline');
    expect(await printer.probe()).toBe('offline');
    expect(fake.documents()).toBe(0);
  });

  it('a printer that answers no status request reads as offline, never as printed', async () => {
    const fake = fakePrinter();
    const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
    fake.put('silent');
    expect(await printer.print(receipt, 'k')).toBe('offline');
    expect(await printer.probe()).toBe('offline');
    expect(fake.documents()).toBe(0);
  });

  it('a long document goes out in writes the USB line takes whole, the bytes in order', async () => {
    const fake = fakePrinter();
    const printer = escposUsbPrinter(fake.line, { columns: 48 }, TIMING);
    const long: PrintDocument = { kind: 'receipt', trading: 'live', lines: Array.from({ length: 200 }, (_, i) => ({ kind: 'pair', left: `Line ${String(i)}`, right: 'RM1.00' }) as const) };
    expect(await printer.print(long, 'long')).toBe('printed');
    const document = fake.writes.filter((write) => !(write[0] === 0x10 && write[1] === 0x04));
    expect(document.every((write) => write.length <= 1024)).toBe(true);
    const sent = String.fromCharCode(...document.flatMap((write) => [...write]));
    expect(sent.indexOf('Line 0 ')).toBeLessThan(sent.indexOf('Line 199 '));
  });
});

describe('the escpos-usb device adapter', () => {
  it('opens the kiosk\'s Printer-80 (USB 0483:5743) only, on its printer interface with no serial setup, and prints on it', async () => {
    const fake = fakePrinter();
    usbSerial.mockClear();
    usbSerial.mockReturnValueOnce({ ...fake.line, close: () => undefined });
    const built = device.real['escpos-usb']?.fromEnv({});
    expect(usbSerial.mock.calls).toEqual([[{ vendorId: 0x0483, productId: 0x5743, setup: 'none', interfaceIndex: 0 }]]);
    if (built?.ok !== true) throw new Error('the adapter did not start on an Android line');
    expect(await built.adapter.print(receipt, 'k')).toBe('printed');
    expect(fake.documents()).toBe(1);
  });

  it('needs the station Android build: off it, the adapter check fails and says why', () => {
    const real = device.real['escpos-usb'];
    expect(real?.fromEnv({})).toEqual({ ok: false, problems: ['the printer runs escpos-usb, which needs the station Android build (no USB serial module here)'] });
  });
});
