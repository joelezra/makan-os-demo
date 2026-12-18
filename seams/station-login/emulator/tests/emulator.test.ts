import { describe, expect, it } from 'vitest';
import { StationLogin } from '../../port/index.ts';
import { stationLoginEmulator } from '../index.ts';

const secret = 'q3Xv7mJ0aB4cD8eF2gH6iK1lM5nP9rS3tU7wY0zA2bC';

describe('the station login', () => {
  it('never shows its secret when stringified, logged or put in a template', () => {
    const login = new StationLogin(secret);
    expect(JSON.stringify({ binding: { outlet: 'KM Test' }, login })).toBe('{"binding":{"outlet":"KM Test"},"login":"[station login]"}');
    expect(String(login)).toBe('[station login]');
    expect([login].join()).not.toContain(secret);
    expect(login.reveal()).toBe(secret);
  });

  it('is at least 32 random bytes, base64url: a short or odd value is refused, without echoing it', () => {
    expect(() => new StationLogin('short')).toThrow('at least 32 random bytes');
    expect(() => new StationLogin(`${secret}=`)).toThrow(/^(?!.*q3Xv7)/);
  });
});

describe('station login emulator', () => {
  it('holds nothing before a claim, then the login it keeps; a new login replaces it', async () => {
    const keystore = stationLoginEmulator();
    expect(await keystore.read()).toBeNull();
    await keystore.keep(new StationLogin(secret));
    expect((await keystore.read())?.reveal()).toBe(secret);
    const next = 'Z'.repeat(43);
    await keystore.keep(new StationLogin(next));
    expect((await keystore.read())?.reveal()).toBe(next);
  });

  it('a locked keystore refuses both ways', async () => {
    const keystore = stationLoginEmulator();
    keystore.arm('locked');
    await expect(keystore.read()).rejects.toThrow('locked');
    await expect(keystore.keep(new StationLogin(secret))).rejects.toThrow('locked');
  });

  it('its saved state and what it observed carry no secret', async () => {
    const keystore = stationLoginEmulator();
    await keystore.keep(new StationLogin(secret));
    expect(JSON.stringify([keystore.state(), keystore.observed()])).not.toContain(secret);
    expect(keystore.state()).toEqual({ scenario: 'healthy', kept: true });
  });
});
