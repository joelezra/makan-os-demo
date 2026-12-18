import type { ScaleReading } from '../port/index.ts';

/**
 * The Aclas OS2's serial frames (9600 8N1, streamed about 26 a second with no
 * request), as captured at the Kampong Mala outlet on 2026-11-08:
 *
 *   01 02 <status> <sign> <weight: 6 chars "00.460"> 6b 67 ("kg") <BCC> 03 04 <flag>
 *
 *   status  'S' stable, 'U' unstable
 *   sign    ' ' positive; '-' under zero, read as under range (never a weight); any other sign is refused
 *   weight  kg with 3 decimals, ASCII ("DD.DDD"); all dashes is under range, as the display shows "------"
 *   BCC     XOR of bytes 2..11
 *   flag    0x10 at zero, 0x00 with weight on: read as nothing, and never a terminator
 *
 * The scale tares and shows net (ADR 0004): the weight is passed on as the
 * scale sent it, never snapped, rounded or corrected. The negative and
 * under-range frames are not captured yet (Joel, 2026-11-08: lifting the bowl
 * after a tare the scale "goes negative and stops and shows ------"): both
 * guesses at their shape read as under range, which asks staff to re-zero.
 */
export type AclasFrame = { readonly kind: 'reading'; readonly reading: ScaleReading } | { readonly kind: 'under-range' } | { readonly kind: 'refused'; readonly why: string };

export interface AclasFrames {
  /** The frames the bytes complete, in order; bytes of a frame not yet whole are held for the next chunk. */
  push(chunk: Uint8Array): AclasFrame[];
  /** How many bytes are held waiting for the rest of a frame. */
  held(): number;
}

const FRAME_LENGTH = 16;
const SOH = 0x01;
const STX = 0x02;
const ETX = 0x03;
const EOT = 0x04;

const STATUS: Readonly<Record<string, boolean>> = { S: true, U: false };
const SIGN: Readonly<Record<string, 1>> = { ' ': 1 };
const WEIGHT = /^(\d{2})\.(\d{3})$/;
const DASHES = /^-+$/;

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/** A frame's 16 bytes, already framed by SOH STX ... ETX EOT: what it says. */
function read(bytes: Uint8Array): AclasFrame {
  let bcc = 0;
  for (let at = 2; at <= 11; at += 1) bcc ^= bytes[at] ?? 0;
  const status = text(bytes.subarray(2, 3));
  const sign = text(bytes.subarray(3, 4));
  const weight = text(bytes.subarray(4, 10));
  const unit = text(bytes.subarray(10, 12));
  const stable = STATUS[status];
  if (stable === undefined) return { kind: 'refused', why: `unknown status '${status}'` };
  if (unit !== 'kg') return { kind: 'refused', why: `unit '${unit}' is not kg` };
  if (sign === '-' || DASHES.test(weight)) return { kind: 'under-range' };
  if (SIGN[sign] === undefined) return { kind: 'refused', why: `unknown sign '${sign}'` };
  const digits = WEIGHT.exec(weight);
  if (digits === null) return { kind: 'refused', why: `weight '${weight}' is not kg with 3 decimals` };
  // Whole kilograms and grams as integers: 0.585 kg is 585 g, never 584.999...
  const netGrams = Number(digits[1]) * 1000 + Number(digits[2]);
  return { kind: 'reading', reading: { netGrams, stable, checksumOk: bcc === bytes[12] } };
}

/**
 * A parser over the scale's byte stream. It finds each frame by its SOH STX
 * start and its ETX EOT at bytes 13 and 14, so garbage between frames, a frame
 * cut short and a chunk boundary anywhere are all skipped or carried over; it
 * holds at most one frame's bytes.
 */
export function aclasFrames(): AclasFrames {
  let held = new Uint8Array(0);
  return {
    push(chunk) {
      const bytes = new Uint8Array(held.length + chunk.length);
      bytes.set(held);
      bytes.set(chunk, held.length);
      const frames: AclasFrame[] = [];
      let at = 0;
      while (at < bytes.length) {
        if (bytes[at] !== SOH || (at + 1 < bytes.length && bytes[at + 1] !== STX)) {
          at += 1;
          continue;
        }
        if (bytes.length - at < FRAME_LENGTH) break;
        if (bytes[at + 13] !== ETX || bytes[at + 14] !== EOT) {
          at += 1;
          continue;
        }
        frames.push(read(bytes.subarray(at, at + FRAME_LENGTH)));
        at += FRAME_LENGTH;
      }
      held = bytes.slice(at);
      return frames;
    },
    held: () => held.length,
  };
}
