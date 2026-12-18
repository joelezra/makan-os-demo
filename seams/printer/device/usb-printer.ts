import type { PrintDocument, PrinterAdapter, PrintOutcome } from '../port/index.ts';
import { escpos, type EscposPaper } from './escpos.ts';

/** How opening the printer's USB line went (UsbSerialModule.kt). */
export type LineOpen = 'open' | 'absent' | 'no-permission' | 'failed';

/** The printer's USB line: the bulk OUT endpoint takes ESC/POS, the bulk IN one brings its status bytes back. */
export interface PrinterLine {
  open(): Promise<LineOpen>;
  /** One bulk write: resolves with how many bytes the printer took, rejects when the write failed. */
  write(bytes: Uint8Array): Promise<number>;
  onBytes(listener: (chunk: Uint8Array) => void): () => void;
  onClosed(listener: () => void): () => void;
}

export interface UsbPrinterTiming {
  /** How long a status request waits for its byte before the printer reads as offline. */
  readonly statusMs: number;
}

const USB_PRINTER_TIMING: UsbPrinterTiming = { statusMs: 500 };

const WRITE_MAX = 1024;
const statusRequest = (n: 1 | 2 | 4) => Uint8Array.of(0x10, 0x04, n);

const READY = { status: 0x16, cause: 0x12, paper: 0x12 } as const;

/**
 * An ESC/POS receipt printer on the USB printer class (the kiosk's
 * Printer-80): before each document it asks the printer's real-time status,
 * prints only when the printer reads ready, and lays the document out itself
 * (escpos.ts). Measured on the Kampong Mala kiosk's Printer-80 on 6 Dec 2026
 * (ready, cover open, the seconds after it shuts); paper out and paper low
 * were not measured, so they answer offline until a capture adds them (board
 * task 79). A printer that answers no status request, a pulled cable or a
 * failed write reads as offline; the line is opened again on the
 * next call, so a replugged printer prints with no restart. It keeps the keys
 * it printed, so a retry in the same run prints nothing more, and a retry
 * while its key still prints waits for that print; the keys live in memory, so
 * a station that restarts mid-print prints again, marked a possible duplicate
 * (receipt-document.ts).
 */
export function escposUsbPrinter(line: PrinterLine, paper: EscposPaper, timing: UsbPrinterTiming = USB_PRINTER_TIMING): PrinterAdapter {
  const printed = new Set<string>();
  let open = false;
  let waiting: ((byte: number) => void) | undefined;

  line.onBytes((chunk) => {
    for (const byte of chunk) {
      const take = waiting;
      waiting = undefined;
      take?.(byte);
    }
  });
  line.onClosed(() => {
    open = false;
  });

  const ensureOpen = async (): Promise<boolean> => {
    if (!open) open = (await line.open().catch((): LineOpen => 'failed')) === 'open';
    return open;
  };

  const ask = async (n: 1 | 2 | 4): Promise<number | undefined> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = new Promise<number | undefined>((resolve) => {
      timer = setTimeout(() => {
        waiting = undefined;
        resolve(undefined);
      }, timing.statusMs);
      waiting = (byte) => {
        clearTimeout(timer);
        resolve(byte);
      };
    });
    try {
      await line.write(statusRequest(n));
    } catch {
      clearTimeout(timer);
      waiting = undefined;
      return undefined;
    }
    return answer;
  };

  const ready = async (): Promise<boolean> =>
    (await ensureOpen()) && (await ask(1)) === READY.status && (await ask(2)) === READY.cause && (await ask(4)) === READY.paper;

  const send = async (bytes: Uint8Array): Promise<boolean> => {
    for (let at = 0; at < bytes.length; at += WRITE_MAX) {
      const chunk = bytes.subarray(at, at + WRITE_MAX);
      const taken = await line.write(chunk).catch(() => -1);
      if (taken !== chunk.length) return false;
    }
    return true;
  };

  let busy: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = busy.then(work, work);
    busy = turn.catch(() => undefined);
    return turn;
  };

  const printOnce = async (document: PrintDocument, idempotencyKey: string): Promise<PrintOutcome> => {
    if (printed.has(idempotencyKey)) return 'printed';
    if (!(await ready())) return 'offline';
    if (!(await send(escpos(document, paper)))) return 'offline';
    printed.add(idempotencyKey);
    return 'printed';
  };

  const printing = new Map<string, Promise<PrintOutcome>>();

  return {
    answers: ['printed', 'offline'],
    print(document: PrintDocument, idempotencyKey: string) {
      const running = printing.get(idempotencyKey);
      if (running !== undefined) return running;
      const print = inTurn(() => printOnce(document, idempotencyKey)).finally(() => printing.delete(idempotencyKey));
      printing.set(idempotencyKey, print);
      return print;
    },
    probe: () => inTurn(async (): Promise<PrintOutcome> => ((await ready()) ? 'printed' : 'offline')),
  };
}
