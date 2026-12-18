import type { Kind } from './personal-data.ts';

/**
 * Made-up values the personal-data check (personal-data.ts) lets through,
 * each with the reason it is not a person's. A value is what the rule
 * normalises a match to: a phone number as 60 and its digits (+60 12-345 6789
 * is 60123456789), an IC or a card as its digits, an email address lowercased.
 * An entry's RegExp (no flags) names a block of values. `paths`, when given,
 * limits the entry to files under those prefixes. Add a value here only when
 * it is made up; a real person's value is replaced, never allowed.
 */
export interface Allowed {
  readonly kind: Kind;
  readonly value: RegExp;
  readonly paths?: readonly string[];
  readonly reason: string;
}

/** Seven digits each one up, or each one down, from the last, wrapping 9 to 0: 1234567, 7890123, 9876543. */
const RUNS = Array.from({ length: 10 }, (_, i) => ['01234567890123456'.slice(i, i + 7), '98765432109876543'.slice(i, i + 7)]).flat();

export const ALLOWED: readonly Allowed[] = [
  { kind: 'phone', value: /^6012345\d{4}$/, reason: "the tests' member numbers: +60 12-345 then four digits counting up from a fixture's base" },
  { kind: 'phone', value: /^6012300\d{4}$/, reason: "the sign-up recipes' numbers: +60 12-300 then four digits, one per recipe" },
  { kind: 'phone', value: /^6012555\d{4}$/, reason: 'the 555 block, the made-up exchange films and tests use' },
  { kind: 'phone', value: new RegExp(`^60\\d+(?:(\\d)\\1{6}|${RUNS.join('|')})$`), reason: 'last seven digits one digit repeated or a straight run (+60 12-123 4567, +60 12-000 0000): made up by construction' },
  { kind: 'email', value: /@\d+(?:\.\d+)+\.[a-z]+$/, paths: ['pnpm-workspace.yaml', 'tools/gate/src/personal-data.ts', 'tools/gate/src/leaks.test.ts'], reason: "a patched package's file, patches/<name>@<version>.patch: a version, not a mail domain (the gate's own files named it before this entry held it, and the push tier reads those commits)" },
  { kind: 'card', value: /^4111111111111111$/, reason: "Visa's published test card number, never a person's (an earlier commit of the card-charge tests held it, and the gate reads that commit)" },
  { kind: 'email', value: /@[a-z0-9-]+\.iam\.gserviceaccount\.com$/, reason: "a GCP service account's name (the deployer the workflow signs in as), not a person's" },
];
