import { PAIRING_CODE_PREFIX, fromBase64url, toBase64url } from '@makan/contracts/client';


const SECRET_BYTES = 32;

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/** 32 bytes from the browser's secure random source, as base64url: a pairing secret, or the login the phone signs in as once bound. */
export function newPairingSecret(): string {
  return toBase64url(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)));
}

/** The pairing QR's text for a secret: `MKP1:` and base64url(sha256(secret)). Throws on a text that is no pairing secret. */
export async function pairingCodeOf(secret: string): Promise<string> {
  const bytes = fromBase64url(secret);
  if (bytes?.length !== SECRET_BYTES) throw new Error('not a pairing secret: 43 base64url characters of 32 random bytes');
  return `${PAIRING_CODE_PREFIX}${toBase64url(await sha256(new Uint8Array(bytes)))}`;
}

/** sha256("station login:<login>") as lower-case hex: what the claim sends in place of the login. */
export async function loginHashOf(login: string): Promise<string> {
  const hash = await sha256(new TextEncoder().encode(`station login:${login}`));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
