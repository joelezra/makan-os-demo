import { Metadata, getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';
import { marketOf, type Market } from '@makan/contracts/client';

/**
 * The one phone parser: the join and lookup pages validate with
 * `parsePhoneInput` as a person types, in the market of where the page is;
 * `start sign-up` and the members query parse with `parseInternationalPhone`
 * (commands.ts), so the wire needs no market. A values module (rule R20),
 * re-exported by values.ts.
 */
export interface ParsedPhone {
  /** +60123456789: what the command carries. */
  readonly e164: string;
  /** 012-345 6789: how the page says it back ("we sent a code to ..."), nationally for a number of the market, internationally for any other. */
  readonly display: string;
  /** A number a code can go to by SMS: a mobile of the market (MY 01x, SG 8xxx and 9xxx: the table's `mobilePrefixes`), or a valid number of another country (any country code, ruling 2026-10-14; the metadata here cannot tell its mobiles apart). */
  readonly mobile: boolean;
}

/**
 * A phone as a person types it, read in `country` (the one picked beside the
 * field) or else in `market` (marketOf: no market reads as Malaysia) when it
 * has no country code; null when it is no valid number. The mobile rule and
 * the national display are the market's own.
 */
export function parsePhoneInput(raw: string, market: Market | undefined, country?: string): ParsedPhone | null {
  const { phone } = marketOf(market);
  const parsed = parsePhoneNumberFromString(raw.trim(), isDialCountry(country) ? country : phone.country);
  if (parsed?.isValid() !== true) return null;
  const ours = parsed.country === phone.country;
  return { e164: parsed.number, display: ours ? parsed.formatNational() : parsed.formatInternational(), mobile: !ours || phone.mobilePrefixes.some((prefix) => parsed.nationalNumber.startsWith(prefix)) };
}

/** A phone as a machine sends it: international form only, `+` and the country code (+60 12-345 6789, +6591234567); null for a national number or no valid one. */
export function parseInternationalPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('+')) return null;
  const parsed = parsePhoneNumberFromString(trimmed);
  return parsed?.isValid() === true ? parsed.number : null;
}

/** A full phone as a person reads it, in international form as libphonenumber's min metadata writes it (+60 12 555 0139); as given when it is not one libphonenumber knows. */
export function phoneShown(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}

/**
 * A masked phone (+6012****789) in the groups its full phone is shown in
 * (+60 12 *** *789): every digit and star in order, spaced as phoneShown
 * spaces a phone with those digits. As given when that is no phone
 * libphonenumber can group.
 */
export function phoneMasked(masked: string): string {
  const grouped = parsePhoneNumberFromString(masked.replaceAll('*', '0'))?.formatInternational();
  const marks = masked.replace('+', '');
  if (grouped === undefined || grouped.replace(/\D/g, '').length !== marks.length) return masked;
  let at = 0;
  return grouped.replace(/\d/g, () => marks.charAt(at++));
}

function isDialCountry(code: string | undefined): code is CountryCode {
  return code !== undefined && (getCountries() as readonly string[]).includes(code);
}

/** Every country a phone can be of, with its dial code (60 for MY): what the sign-up page's country list holds. */
export function dialCountries(): readonly { readonly code: string; readonly dial: string }[] {
  return getCountries().map((code) => ({ code, dial: getCountryCallingCode(code) }));
}

/**
 * The country of a phone from its first digits, which a masked phone keeps
 * (+6012****789 is Malaysia): the dial code they start with (no dial code is
 * the start of another), read as that code's main country (+1 is the US).
 * Null when no dial code fits.
 */
export function countryOfPhone(phone: string): string | null {
  const digits = phone.replace(/^\+/, '');
  // libphonenumber's metadata lists each dial code's countries main first; its typings leave the reader out.
  const codes = (new Metadata() as unknown as { countryCallingCodes: () => Readonly<Record<string, readonly string[]>> }).countryCallingCodes();
  for (const length of [1, 2, 3]) {
    const main = codes[digits.slice(0, length)]?.[0];
    if (main !== undefined && main !== '001') return main;
  }
  return null;
}
