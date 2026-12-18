import { describe, expect, it } from 'vitest';
import { parseTagNumber, readScan } from '../values.ts';

const PASS = 'q7N2xV9kLm3Pz8Rt4Yw6Bc1Hd5Gf0Js2';

describe('the kiosk scan router', () => {
  it('reads a member pass as a member pass, and carries no character of it', () => {
    const read = readScan(PASS);
    expect(read).toEqual({ kind: 'member QR' });
  });

  it('reads a cash voucher card by its KMV- prefix, in any case', () => {
    expect(readScan('KMV-7Q4M2K9XHR')).toEqual({ kind: 'voucher card' });
    expect(readScan('kmv-7q4m2k9xhr')).toEqual({ kind: 'voucher card' });
  });

  it.each([
    ['KM-BZ-7K2M9QXA4T0B', 'buzzer', '7K2M9QXA4T0B'],
    ['km-bz-7k2m9qxa4t0b', 'buzzer', '7K2M9QXA4T0B'],
    ['KM-CL-H3V8N1WZQ6RD', 'clip', 'H3V8N1WZQ6RD'],
    ['KM-BZ-7', 'buzzer', '7'],
    ['KM-CL-042', 'clip', '042'],
  ])('reads %s as a %s with code %s, for the kiosk to look up in its pool', (scanned, kind, code) => {
    expect(readScan(scanned)).toEqual({ kind, code });
  });

  it.each(['KM-BZ-', 'KM-BZ-7-a', 'KM-CL-'.padEnd(27, 'A'), 'KM-XX-7', 'https://member.kampongmalamy.com/join/x', '', 'hello'])('reads %j as unknown', (code) => {
    expect(readScan(code)).toEqual({ kind: 'unknown' });
  });

  it('takes the first match: a code shaped as a member pass is one, whatever it starts with', () => {
    expect(readScan('KMV-'.padEnd(40, 'a'))).toEqual({ kind: 'member QR' });
    expect(readScan('KM-BZ-'.padEnd(40, '7'))).toEqual({ kind: 'member QR' });
  });

  it('ignores the spaces and the line end a scanner may add', () => {
    expect(readScan(' KM-BZ-7K2M9QXA4T0B\n')).toEqual({ kind: 'buzzer', code: '7K2M9QXA4T0B' });
  });
});

describe('a tag number typed on the number pad', () => {
  it.each([
    ['1', 1],
    ['7', 7],
    ['007', 7],
    ['999', 999],
  ])('reads %j as %d', (typed, number) => {
    expect(parseTagNumber(typed)).toBe(number);
  });

  it.each(['', '0', '000', '1000', '12a', '-1', '1.5', ' '])('refuses %j', (typed) => {
    expect(parseTagNumber(typed)).toBeNull();
  });
});
