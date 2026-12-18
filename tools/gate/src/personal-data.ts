import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOWED, type Allowed } from './personal-data.allow.ts';
import { addedLines, headTree, scanArgs, type Added } from './scanned.ts';

/**
 * The personal-data check (`pnpm run personal-data`): a real person's data
 * must never reach GitHub or a CI runner. It reads the commits being pushed
 * (the push tier) or the whole tree at HEAD (CI), see scanned.ts, and fails on
 * any of the kinds below that personal-data.allow.ts does not name.
 *
 *   phone  a Malaysian mobile number, 01x, 601x or +60 1x, 9 or 10 digits
 *          after the 0.
 *   ic     a Malaysian MyKad number, YYMMDD-PB-####, with or without the
 *          dashes: the date must be a real date and PB a place-of-birth code
 *          the registry issues.
 *   email  an address outside the domains reserved for examples, tests and
 *          the local network (RFC 2606, RFC 6761, RFC 6762).
 *   card   a 13 to 19 digit card number of a known network that passes Luhn.
 *
 * The rules are tried in that order and a span of text is one finding:
 * 601234567890 reads as a phone number, not also as an IC.
 */
export type Kind = 'phone' | 'ic' | 'email' | 'card';

export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly kind: Kind;
  /** The match with all but its first two and last two characters starred: never the value itself. */
  readonly preview: string;
  readonly commit?: string;
}

interface Rule {
  readonly pattern: RegExp;
  /** The value allowlist entries name: digits only, or the lowercased address. Null when the match is not one. */
  readonly value: (match: RegExpExecArray) => string | null;
}

/** Place-of-birth codes the registry never issues (JPN): 00, 17-20, 69, 70, 73, 80, 81, 94-97. */
const UNISSUED_PB = new Set([0, 17, 18, 19, 20, 69, 70, 73, 80, 81, 94, 95, 96, 97]);
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** RFC 2606 and RFC 6761 reserve these for documentation and tests, RFC 6762 .local for the local network. */
const EXAMPLE_DOMAIN = /(?:^|\.)(?:example\.(?:com|org|net)|example|test|invalid|localhost|local)$/;
/** Visa 4, Mastercard 51-55 and 2221-2720, Amex 34 and 37, Discover 6011 and 65, JCB 35, UnionPay 62. */
const CARD_NETWORK = /^(?:4|5[1-5]|2(?:2[2-9][1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)|3[47]|6011|65|35|62)/;

export const RULES: Readonly<Record<Kind, Rule>> = {
  phone: {
    pattern: /(?<![\w+])(?:\+60[ -]?|60|0)1\d(?:[ -]?\d){7,8}(?!\w)/g,
    value: ([match]) => `60${match.replace(/\D/g, '').replace(/^60|^0/, '')}`,
  },
  ic: {
    pattern: /(?<![\w-])(\d{2})(\d{2})(\d{2})(-?)(\d{2})\4(\d{4})(?![\w-])/g,
    value: ([match, , mm, dd, , pb]) => {
      const [month, day] = [Number(mm), Number(dd)];
      const real = month >= 1 && month <= 12 && day >= 1 && day <= (DAYS[month - 1] ?? 0) && !UNISSUED_PB.has(Number(pb));
      return real ? match.replaceAll('-', '') : null;
    },
  },
  email: {
    pattern: /(?<![\w.%+-])[A-Za-z0-9][\w.%+-]*@((?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,})(?![\w-])/g,
    value: ([match, domain = '']) => (EXAMPLE_DOMAIN.test(domain.toLowerCase()) ? null : match.toLowerCase()),
  },
  card: {
    pattern: /(?<![\w-])\d(?:[ -]?\d){12,18}(?![\w-])/g,
    value: ([match]) => {
      const digits = match.replace(/\D/g, '');
      return CARD_NETWORK.test(digits) && luhn(digits) ? digits : null;
    },
  },
};

export function luhn(digits: string): boolean {
  let sum = 0;
  for (const [i, number] of Array.from(digits, Number).reverse().entries()) {
    const digit = number * (i % 2 === 1 ? 2 : 1);
    sum += digit > 9 ? digit - 9 : digit;
  }
  return sum % 10 === 0;
}

/** Files that hold no person: the lockfile (package names, versions, hashes) and binaries, which skip themselves (a NUL byte). */
const SKIPPED = new Set(['pnpm-lock.yaml']);

function allowed(entry: Allowed, kind: Kind, value: string, path: string): boolean {
  return entry.kind === kind && entry.value.test(value) && (entry.paths === undefined || entry.paths.some((prefix) => path.startsWith(prefix)));
}

export function redact(match: string): string {
  return match.length <= 6 ? '*'.repeat(match.length) : `${match.slice(0, 2)}${match.slice(2, -2).replace(/[^ \-.@]/g, '*')}${match.slice(-2)}`;
}

/**
 * Every unallowed personal value on one line. A span of text is read by the
 * first rule whose pattern matches it, even when it is allowed or not a real
 * one: +601123456789 is an allowed phone number, never then an IC.
 */
export function scanLine(path: string, line: number, text: string, allow: readonly Allowed[] = ALLOWED): readonly Finding[] {
  const findings: Finding[] = [];
  const taken: [number, number][] = [];
  for (const kind of Object.keys(RULES) as Kind[]) {
    for (const match of text.matchAll(RULES[kind].pattern)) {
      const [start, end] = [match.index, match.index + match[0].length];
      if (taken.some(([from, to]) => start < to && end > from)) continue;
      taken.push([start, end]);
      const value = RULES[kind].value(match);
      if (value === null) continue;
      if (!allow.some((entry) => allowed(entry, kind, value, path))) findings.push({ path, line, kind, preview: redact(match[0]) });
    }
  }
  return findings;
}

export function scanText(path: string, text: string, allow: readonly Allowed[] = ALLOWED): readonly Finding[] {
  if (SKIPPED.has(path) || text.includes('\0')) return [];
  return text.split('\n').flatMap((line, i) => scanLine(path, i + 1, line, allow));
}

export function scanAdded(lines: Iterable<Added>, allow: readonly Allowed[] = ALLOWED): readonly Finding[] {
  const findings: Finding[] = [];
  for (const added of lines) {
    if (SKIPPED.has(added.path) || added.text.includes('\0')) continue;
    findings.push(...scanLine(added.path, added.line, added.text, allow).map((finding) => ({ ...finding, commit: added.commit })));
  }
  return findings;
}

export function said(finding: Finding): string {
  return `${finding.commit === undefined ? '' : `${finding.commit.slice(0, 8)} `}${finding.path}:${String(finding.line)}  ${finding.kind}  ${finding.preview}`;
}

if (import.meta.main) {
  const scan = scanArgs(process.argv.slice(2));
  const findings: Finding[] = [];
  if (scan.tree) {
    const tree = headTree();
    try {
      for (const path of tree.files) if (lstatSync(join(tree.dir, path)).isFile()) findings.push(...scanText(path, readFileSync(join(tree.dir, path), 'utf8')));
    } finally {
      tree.remove();
    }
  }
  if (scan.commits !== null) findings.push(...scanAdded(addedLines(scan.commits)));
  process.stdout.write(`personal-data: ${scan.said}\n`);
  for (const finding of findings) process.stdout.write(`${said(finding)}\n`);
  if (findings.length > 0) {
    process.stderr.write(
      `\npersonal-data: ${String(findings.length)} personal value(s) above. Replace each with a made-up one (an @example.com address, a number personal-data.allow.ts already names), or, for a value that is made up, add it to tools/gate/src/personal-data.allow.ts with the reason.\n`,
    );
    process.exit(1);
  }
  process.stdout.write('personal-data: clean\n');
}
