import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { luhn, redact, scanLine, scanText } from './personal-data.ts';
import { ALLOWED, type Allowed } from './personal-data.allow.ts';
import { parseLog, scanArgs } from './scanned.ts';
import { withBase, type Step } from './steps.ts';

/**
 * The leak checks (secrets.ts, personal-data.ts) each fail on a planted value
 * and pass the made-up ones. Every planted value is built at run time from
 * parts, so this file holds none whole and the checks pass over it.
 */
const REPO_ROOT = new URL('../../../', import.meta.url).pathname;
const join3 = (...parts: string[]) => parts.join('');

/** A Luhn-valid card number from its first digits. */
function card(prefix: string): string {
  const check = Array.from('0123456789').find((digit) => luhn(prefix + digit)) ?? '';
  return prefix + check;
}

const PLANTED = {
  phone: join3('+60', '17-', '482 ', '9031'),
  ic: join3('850314', '-14-', '5521'),
  email: join3('siti.aminah', '@', 'gmail.com'),
  card: card(join3('4532', '0151', '1283', '036')),
} as const;

const kinds = (text: string, allow: readonly Allowed[] = []) => scanLine('src/a.ts', 1, text, allow).map((finding) => finding.kind);

describe('personal-data: each rule fails on a planted value', () => {
  it('a Malaysian mobile number, in each way people write one', () => {
    expect(kinds(`call ${PLANTED.phone}`)).toEqual(['phone']);
    expect(kinds(join3('0174', '829031'))).toEqual(['phone']);
    expect(kinds(join3('6011', '4829', '0317'))).toEqual(['phone']);
    expect(kinds(join3('+60 11-', '4829 0317'))).toEqual(['phone']);
  });

  it('the allowlist passes a phone number whose last seven digits are one digit or a straight run, and no other', () => {
    expect(kinds(join3('+6012', '1234567'), ALLOWED)).toEqual([]);
    expect(kinds(join3('+6019', '8765432'), ALLOWED)).toEqual([]);
    expect(kinds(join3('+6012', '0000000'), ALLOWED)).toEqual([]);
    expect(kinds(join3('+601123', '456789'), ALLOWED)).toEqual([]);
    expect(kinds(join3('+6012', '1234568'), ALLOWED)).toEqual(['phone']);
    expect(kinds(PLANTED.phone, ALLOWED)).toEqual(['phone']);
  });

  it('an IC with a real date and an issued place of birth, with or without dashes; a wrong date or an unissued code passes', () => {
    expect(kinds(`ic: ${PLANTED.ic}`)).toEqual(['ic']);
    expect(kinds(PLANTED.ic.replaceAll('-', ''))).toEqual(['ic']);
    expect(kinds(join3('851314', '-14-', '5521'))).toEqual([]);
    expect(kinds(join3('850231', '-14-', '5521'))).toEqual([]);
    expect(kinds(join3('850314', '-17-', '5521'))).toEqual([]);
    expect(kinds(join3('850314', '-14', '5521'))).toEqual([]);
  });

  it('an email address, but not one on a domain reserved for examples or tests', () => {
    expect(kinds(`to: ${PLANTED.email}`)).toEqual(['email']);
    for (const made of ['owner@example.com', 'a@shop.example', 'b@kitchen.test', 'op@ngj.local', 'x@y.invalid']) expect(kinds(made), made).toEqual([]);
  });

  it("the allowlist passes a patched package's version in pnpm-workspace.yaml, and nowhere else", () => {
    const patch = join3('pkg@3.4.9: patches/pkg', '@', '3.4.9.patch');
    expect(scanLine('pnpm-workspace.yaml', 1, patch, ALLOWED)).toEqual([]);
    expect(scanLine('src/a.ts', 1, patch, ALLOWED).map((finding) => finding.kind)).toEqual(['email']);
  });

  it('a card number of a known network that passes Luhn, plain or in groups; one that fails Luhn, or of no network, passes', () => {
    expect(kinds(PLANTED.card)).toEqual(['card']);
    expect(kinds(PLANTED.card.replace(/(\d{4})(?=\d)/g, '$1 '))).toEqual(['card']);
    expect(kinds(PLANTED.card.slice(0, -1) + String((Number(PLANTED.card.at(-1)) + 1) % 10))).toEqual([]);
    expect(kinds(card(join3('9532', '0151', '1283', '036')))).toEqual([]);
  });

  it('an allowlist entry lets its value through, and only under its paths when it names some', () => {
    const allow: readonly Allowed[] = [{ kind: 'email', value: /@gmail\.com$/, paths: ['tests/'], reason: 'test' }];
    expect(scanLine('tests/a.test.ts', 1, PLANTED.email, allow)).toEqual([]);
    expect(scanLine('src/a.ts', 1, PLANTED.email, allow).map((finding) => finding.kind)).toEqual(['email']);
    expect(kinds(PLANTED.phone, [{ kind: 'phone', value: /^6017482\d{4}$/, reason: 'test' }])).toEqual([]);
  });

  it('a finding shows the file, the line and a redacted preview, never the value', () => {
    const [finding] = scanText('src/a.ts', `one\nic ${PLANTED.ic}\n`, []);
    expect(finding).toEqual({ path: 'src/a.ts', line: 2, kind: 'ic', preview: '85****-**-**21' });
    expect(redact(PLANTED.email)).not.toContain('aminah');
  });

  it('the lockfile and binary files are skipped', () => {
    expect(scanText('pnpm-lock.yaml', PLANTED.email, [])).toEqual([]);
    expect(scanText('a.png', `\0${PLANTED.email}`, [])).toEqual([]);
  });
});

describe('what the leak checks read', () => {
  it('the push tier reads the pushed commits; CI the tree, and the branch when it has a base; a base git cannot read falls back to the tree', () => {
    const git = (ok: boolean) => () => ok;
    expect(scanArgs(['--pushed', '--base', 'origin/main'], git(true))).toMatchObject({ tree: false, commits: 'origin/main..HEAD' });
    expect(scanArgs(['--base', 'origin/main'], git(true))).toMatchObject({ tree: true, commits: 'origin/main..HEAD' });
    expect(scanArgs([], git(true))).toMatchObject({ tree: true, commits: null });
    expect(scanArgs(['--pushed', '--base', 'origin/gone'], git(false))).toMatchObject({ tree: true, commits: null });
  });

  it('the gate hands its base to the steps that take one', () => {
    const steps: readonly Step[] = [
      { script: 'secrets', why: '', tier: 'push', scope: 'always', takesBase: true, job: 'static' },
      { script: 'test', why: '', tier: 'push', scope: 'always', job: 'unit' },
    ];
    expect(withBase(steps, 'origin/main').map((step) => step.args)).toEqual([['--base', 'origin/main'], undefined]);
    expect(withBase(steps, undefined)).toBe(steps);
  });

  it("a commit's added lines carry its file and line numbers; removed lines and file headers are not read", () => {
    const log = ['commit c1', 'diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -3,0 +4,2 @@', '+one', '++++ two', 'diff --git a/gone.ts b/gone.ts', '--- a/gone.ts', '+++ /dev/null', '@@ -1 +0,0 @@', '-old'].join('\n');
    expect(parseLog(log)).toEqual([
      { commit: 'c1', path: 'a.ts', line: 4, text: 'one' },
      { commit: 'c1', path: 'a.ts', line: 5, text: '+++ two' },
    ]);
  });
});

/** A git repository with one base commit; `commit` adds a commit writing the given files. */
function repository() {
  const dir = mkdtempSync(join(tmpdir(), 'leaks-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, env, encoding: 'utf8' }).trim();
  const commit = (files: Readonly<Record<string, string | null>>) => {
    for (const [path, text] of Object.entries(files)) {
      if (text === null) rmSync(join(dir, path));
      else {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      }
    }
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'c');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  const base = commit({ 'README.md': 'a repository\n' });
  const check = (script: 'secrets' | 'personal-data', ...args: string[]) => {
    const run = spawnSync('node', [join(REPO_ROOT, 'tools/gate/src', `${script}.ts`), ...args], { cwd: dir, env, encoding: 'utf8' });
    return { status: run.status, out: run.stdout + run.stderr };
  };
  /** Merges a side branch off `from` that rewrites README.md, resolving the conflict with `resolved`: a merge whose own change no commit before it holds. */
  const mergeResolving = (from: string, resolved: string) => {
    const main = git('rev-parse', 'HEAD');
    commit({ 'README.md': 'main\n' });
    git('checkout', '-q', '-b', 'side', from);
    commit({ 'README.md': 'side\n' });
    git('checkout', '-q', '-');
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'merge', '-q', 'side'], { cwd: dir, env });
    writeFileSync(join(dir, 'README.md'), resolved);
    git('add', '-A');
    git('commit', '-q', '--no-edit');
    return main;
  };
  return { base, commit, check, mergeResolving };
}

/** gitleaks downloads once (secrets.ts), then each run is a second or two. */
describe('the checks end to end, in a repository with the value committed', { timeout: 120_000 }, () => {
  it('personal-data fails on each planted value, pushed or in the tree, and prints where, never the value; a value removed before the push still fails it', () => {
    const repo = repository();
    repo.commit({ 'src/members.ts': Object.values(PLANTED).map((value) => `export const v = '${value}';`).join('\n') });
    const pushed = repo.check('personal-data', '--pushed', '--base', repo.base);
    expect(pushed.status).toBe(1);
    for (const [line, kind] of ['phone', 'ic', 'email', 'card'].entries()) expect(pushed.out).toContain(`src/members.ts:${String(line + 1)}  ${kind}`);
    for (const value of Object.values(PLANTED)) expect(pushed.out).not.toContain(value);
    expect(repo.check('personal-data').status).toBe(1);
    repo.commit({ 'src/members.ts': null });
    expect(repo.check('personal-data', '--pushed', '--base', repo.base).status).toBe(1);
    expect(repo.check('personal-data').status).toBe(0);
  });

  it('secrets fails on a planted GitHub token, pushed or in the tree, and prints it redacted; a token removed before the push still fails it', () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const token = `ghp_${[...randomBytes(36)].map((byte) => alphabet[byte % alphabet.length]).join('')}`;
    const repo = repository();
    repo.commit({ 'src/deploy.ts': `export const token = '${token}';\n` });
    const pushed = repo.check('secrets', '--pushed', '--base', repo.base);
    expect(pushed.status).toBe(1);
    expect(pushed.out).toContain('github-pat');
    expect(pushed.out).not.toContain(token.slice(4));
    expect(repo.check('secrets').status).toBe(1);
    repo.commit({ 'src/deploy.ts': null });
    expect(repo.check('secrets', '--pushed', '--base', repo.base).status).toBe(1);
    expect(repo.check('secrets').status).toBe(0);
  });

  it('both checks read what a merge commit adds, a value typed into a conflict resolution', () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const token = `ghp_${[...randomBytes(36)].map((byte) => alphabet[byte % alphabet.length]).join('')}`;
    const repo = repository();
    const pushedFrom = repo.mergeResolving(repo.base, `owner ${PLANTED.email}\ntoken = '${token}'\n`);
    const pushed = repo.check('personal-data', '--pushed', '--base', pushedFrom);
    expect(pushed.status).toBe(1);
    expect(pushed.out).toContain('README.md:1  email');
    expect(repo.check('secrets', '--pushed', '--base', pushedFrom).status).toBe(1);
  });

  it(".gitleaks.toml's allowlist lets a made-up value through in the tests it names, and nowhere else", () => {
    const fake = /const secret = '([^']+)'/.exec(readFileSync(join(REPO_ROOT, 'seams/station-login/device/tests/device.test.ts'), 'utf8'))?.[1] ?? '';
    expect(fake).not.toBe('');
    const repo = repository();
    repo.commit({ 'seams/station-login/device/tests/device.test.ts': `const secret = '${fake}';\n` });
    expect(repo.check('secrets', '--pushed', '--base', repo.base).status).toBe(0);
    repo.commit({ 'packages/cloud/src/login.ts': `const secret = '${fake}';\n` });
    expect(repo.check('secrets', '--pushed', '--base', repo.base).status).toBe(1);
  });
});
