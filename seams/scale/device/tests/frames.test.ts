import { describe, expect, it } from 'vitest';
import { aclasFrames, type AclasFrame } from '../frames.ts';

/** Frames captured off the Aclas OS2 at the Kampong Mala outlet, 2026-11-08 (pos-scale-adapter evidence/facts-mods-on-2026-11-08.md). */
const hex = (text: string) => Uint8Array.from(text.split(' ').map((byte) => Number.parseInt(byte, 16)));
const STABLE_ZERO = hex('01 02 53 20 30 30 2e 30 30 30 6b 67 61 03 04 10');
const UNSTABLE_ZERO = hex('01 02 55 20 30 30 2e 30 30 30 6b 67 67 03 04 10');
const STABLE_460 = hex('01 02 53 20 30 30 2e 34 36 30 6b 67 63 03 04 00');

/** A frame as the scale would send it, its BCC computed (XOR of bytes 2..11), for shapes not captured yet. */
function frame(status: string, sign: string, weight: string, unit = 'kg', flag = 0x00): Uint8Array {
  const body = Array.from(`${status}${sign}${weight}${unit}`, (char) => char.charCodeAt(0));
  const bcc = body.reduce((xor, byte) => xor ^ byte, 0);
  return Uint8Array.from([0x01, 0x02, ...body, bcc, 0x03, 0x04, flag]);
}

const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));
const parse = (...chunks: Uint8Array[]): AclasFrame[] => {
  const frames = aclasFrames();
  return chunks.flatMap((chunk) => frames.push(chunk));
};
const reading = (netGrams: number, stable: boolean, checksumOk = true): AclasFrame => ({ kind: 'reading', reading: { netGrams, stable, checksumOk } });

describe('Aclas OS2 frames', () => {
  it('reads the three captured frames as the scale showed them', () => {
    expect(parse(STABLE_ZERO, UNSTABLE_ZERO, STABLE_460)).toEqual([reading(0, true), reading(0, false), reading(460, true)]);
  });

  it('builds grams from the digits, never through a float', () => {
    // 1.005 kg * 1000 is 1004.9999999999999 in floating point, and 2.010 kg * 1000 is 2009.9999999999998.
    expect(parse(frame('S', ' ', '01.005'), frame('S', ' ', '02.010'), frame('S', ' ', '14.995'), frame('S', ' ', '30.000'), frame('S', ' ', '00.005'))).toEqual([reading(1005, true), reading(2010, true), reading(14_995, true), reading(30_000, true), reading(5, true)]);
  });

  it('reads a frame split across chunks, at every byte', () => {
    for (let cut = 1; cut < STABLE_460.length; cut += 1) {
      expect(parse(STABLE_460.slice(0, cut), STABLE_460.slice(cut))).toEqual([reading(460, true)]);
    }
    expect(parse(...[...STABLE_460].map((byte) => Uint8Array.of(byte)))).toEqual([reading(460, true)]);
  });

  it('reads many frames in one chunk', () => {
    expect(parse(join(STABLE_ZERO, STABLE_460, UNSTABLE_ZERO))).toEqual([reading(0, true), reading(460, true), reading(0, false)]);
  });

  it('frames on SOH STX ... ETX EOT and one trailing byte, whatever that byte holds', () => {
    // The trailing flag is 0x10 at zero and 0x00 with weight on: splitting on a fixed last byte loses the weighed frames.
    expect(parse(frame('S', ' ', '01.250', 'kg', 0x10), frame('S', ' ', '01.250', 'kg', 0x00), frame('S', ' ', '01.250', 'kg', 0x01))).toEqual([reading(1250, true), reading(1250, true), reading(1250, true)]);
  });

  it('skips garbage before, between and after frames, and a lone SOH STX inside it', () => {
    const garbage = Uint8Array.of(0x00, 0xff, 0x01, 0x02, 0x41, 0x03, 0x99);
    expect(parse(join(garbage, STABLE_460, garbage, STABLE_ZERO, garbage))).toEqual([reading(460, true), reading(0, true)]);
  });

  it('finds a frame that starts inside a cut-off one', () => {
    // A frame cut short by a reconnect: its first bytes, then a whole frame.
    expect(parse(join(STABLE_ZERO.slice(0, 7), STABLE_460))).toEqual([reading(460, true)]);
  });

  it('marks a frame whose BCC does not match as checksum not ok, never a good reading', () => {
    const bad = STABLE_460.slice();
    bad[12] = 0x00;
    expect(parse(bad)).toEqual([reading(460, true, false)]);
    const flipped = STABLE_460.slice();
    flipped[8] = 0x35; // "00.450": a corrupted digit
    expect(parse(flipped)).toEqual([reading(450, true, false)]);
  });

  it('refuses a shape it does not know, so it is never read as a weight', () => {
    const refused = (frames: AclasFrame[]) => frames.map((one) => one.kind);
    expect(refused(parse(frame('X', ' ', '00.460')))).toEqual(['refused']);
    expect(refused(parse(frame('S', '+', '00.460')))).toEqual(['refused']);
    // Overload, and anything else that is not DD.DDD.
    expect(refused(parse(frame('S', ' ', '  OL  '), frame('S', ' ', '0.4600'), frame('S', ' ', '00,460'), frame('S', ' ', '-0.460')))).toEqual(['refused', 'refused', 'refused', 'refused']);
    expect(refused(parse(frame('S', ' ', '00.460', 'lb')))).toEqual(['refused']);
  });

  it('says why it refused', () => {
    expect(parse(frame('X', ' ', '00.460'))).toEqual([{ kind: 'refused', why: "unknown status 'X'" }]);
    expect(parse(frame('S', '+', '00.460'))).toEqual([{ kind: 'refused', why: "unknown sign '+'" }]);
    expect(parse(frame('S', ' ', '  OL  '))).toEqual([{ kind: 'refused', why: "weight '  OL  ' is not kg with 3 decimals" }]);
    expect(parse(frame('S', ' ', '00.460', 'lb'))).toEqual([{ kind: 'refused', why: "unit 'lb' is not kg" }]);
  });

  it('holds only one frame of bytes while it waits, whatever the line sends', () => {
    const frames = aclasFrames();
    for (let i = 0; i < 1000; i += 1) frames.push(Uint8Array.of(0x55, 0x01, 0x02, 0x53));
    expect(frames.held()).toBeLessThan(16);
    expect(frames.push(STABLE_460)).toEqual([reading(460, true)]);
  });

  it('reads a weight under zero, or a dashed weight, as under range: the scale needs re-zeroing, never a weight', () => {
    // Joel on the iMin, 2026-11-08: lifting the bowl after a tare, the scale "goes negative and stops and shows ------".
    // The frame shape is not captured yet: a '-' sign or a weight of dashes is taken as that state, stable or not.
    const underRange: AclasFrame = { kind: 'under-range' };
    expect(parse(frame('S', '-', '00.460'), frame('U', '-', '00.005'), frame('S', ' ', '------'), frame('U', '-', '------'))).toEqual([underRange, underRange, underRange, underRange]);
  });
});
