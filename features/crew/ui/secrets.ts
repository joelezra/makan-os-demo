import { PIN_DIGITS } from '../domain/values.ts';

/** The hex SHA-256 of `purpose:salt:secret`, as the crew decider's secretHashOf computes it: a page sends only this for a link's token, never the token. */
export async function secretHash(purpose: 'sign-up link', salt: string, secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${purpose}:${salt}:${secret}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** A PIN of PIN_DIGITS random digits, each drawn evenly. */
export function newPin(): string {
  const digits: string[] = [];
  const byte = new Uint8Array(1);
  while (digits.length < PIN_DIGITS) {
    crypto.getRandomValues(byte);
    const value = byte[0] ?? 255;
    if (value < 250) digits.push(String(value % 10));
  }
  return digits.join('');
}
