import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { added, banned, canonical, changesSince, commentsOf, perFolder, unproven, type Change, type Kind } from './comments.ts';

const kinds = (path: string, text: string): readonly [Kind, string][] => commentsOf(path, text).map((comment) => [comment.kind, comment.text]);
const kindOf = (path: string, text: string): Kind | undefined => commentsOf(path, text)[0]?.kind;
const change = (path: string, base: string | null, head: string | null): Change => ({ path, base, head });

describe('the keep-list: what a comment may be', () => {
  it('a /** */ doc on an exported declaration, on a member of one, or on a name exported by a later `export { }`', () => {
    const text = [
      '/** doc */',
      'export function f(): void {}',
      'export interface I {',
      '  /** member */',
      '  readonly a: string;',
      '  b: {',
      '    /** nested member */',
      '    c: number;',
      '  };',
      '}',
      'export class C {',
      '  /** public member */',
      '  run(): void {}',
      '  /** private member */',
      '  private hide(): void {}',
      '  /** private name */',
      '  #secret = 1;',
      '}',
      '/** exported later */',
      'const later = 1;',
      'export { later };',
      '/** default */',
      'export default class D {}',
    ].join('\n');
    expect(kinds('a.ts', text)).toEqual([
      ['doc', '/** doc */'],
      ['doc', '/** member */'],
      ['doc', '/** nested member */'],
      ['doc', '/** public member */'],
      ['banned', '/** private member */'],
      ['banned', '/** private name */'],
      ['doc', '/** exported later */'],
      ['doc', '/** default */'],
    ]);
  });

  it('bans a doc on a declaration nothing exports, a doc inside a function body or an initializer, a line comment on an export and all but the last of stacked docs', () => {
    const text = [
      '/** module header */',
      '/** the doc */',
      'export const rules = [',
      '  /** in an initializer */',
      '  1,',
      '];',
      '// line comment on an export',
      'export function g(): number {',
      '  /** in a body */',
      '  return 1;',
      '}',
      '/** private helper */',
      'function h(): void {}',
      'h();',
    ].join('\n');
    expect(kinds('a.ts', text)).toEqual([
      ['banned', '/** module header */'],
      ['doc', '/** the doc */'],
      ['banned', '/** in an initializer */'],
      ['banned', '// line comment on an export'],
      ['banned', '/** in a body */'],
      ['banned', '/** private helper */'],
    ]);
  });

  it('keeps the tool directives with their reason and bans a bare one', () => {
    expect(kindOf('a.ts', '// @ts-expect-error T01 a Personal is not a string\nconst a: string = b;')).toBe('directive');
    expect(kindOf('a.ts', '// @ts-expect-error\nconst a: string = b;')).toBe('banned');
    expect(kindOf('a.ts', '// @ts-ignore it is fine\nconst a: string = b;')).toBe('banned');
    expect(kindOf('a.ts', '// eslint-disable-next-line no-console -- the CLI prints\nconsole.log(1);')).toBe('directive');
    expect(kindOf('a.ts', '/* eslint-disable no-restricted-syntax -- E07: a legacy page */\nconst a = 1;')).toBe('directive');
    expect(kindOf('a.ts', '// eslint-disable-next-line no-console\nconsole.log(1);')).toBe('banned');
    expect(kindOf('a.ts', 'const a = 1;\n/* eslint-enable no-console */')).toBe('directive');
    expect(kindOf('a.ts', '// prettier-ignore\nconst a = [1,0,\n0,1];')).toBe('directive');
    expect(kindOf('a.ts', '/* c8 ignore next */\nconst a = 1;')).toBe('directive');
    expect(kindOf('a.ts', '/* v8 ignore next 2 */\nconst a = 1;')).toBe('directive');
    expect(kindOf('a.ts', '/// <reference types="vite/client" />\nconst a = 1;')).toBe('directive');
    expect(kindOf('a.test.ts', `${['// @vitest', 'environment happy-dom'].join('-')}\nconst a = 1;`)).toBe('directive');
    expect(kindOf('a.ts', '#!/usr/bin/env node\nconst a = 1;')).toBeUndefined();
  });

  it('keeps a URL, a license header and the probe header src/probes.ts reads, and nothing else', () => {
    expect(kindOf('a.ts', '// iSMS caps a message at 160 characters: https://www.isms.com.my/sms-api-documentation.php\nconst a = 160;')).toBe('url');
    expect(kindOf('a.ts', '// Copyright 2026 Example Sdn Bhd. MIT License.\nconst a = 1;')).toBe('license');
    expect(kindOf('a.ts', 'const a = 1;\n// Copyright 2026 Example Sdn Bhd. MIT License.\nconst b = 1;')).toBe('banned');
    expect(kindOf('tools/boundaries/probes/repo/packages/domain/src/uses-date.ts', '// probe: E01\nexport const now = Date.now();')).toBe('probe');
    expect(kindOf('packages/domain/src/uses-date.ts', '// probe: E01\nexport const now = Date.now();')).toBe('banned');
    expect(kindOf('a.ts', '// works around the store being slow\nconst a = 1;')).toBe('banned');
    expect(kindOf('a.ts', 'const a = 1; /* trailing */')).toBe('banned');
  });

  it('reads comments where code is, never in strings, templates or JSX text', () => {
    const text = ["const a = '// not a comment';", 'const b = `/* nor this */ ${a /* this */}`;', 'export const C = () => <p>// nor this{/* but this */}</p>;'].join('\n');
    expect(kinds('a.tsx', text)).toEqual([
      ['banned', '/* this */'],
      ['banned', '/* but this */'],
    ]);
  });

  it('counts a comment in an empty block once', () => {
    expect(kinds('a.ts', 'try { f(); } catch {\n  // ignored\n}')).toEqual([['banned', '// ignored']]);
  });
});

describe('the ratchet: a branch may not add a banned comment', () => {
  const base = ['export function total(a: number, b: number): number {', '  // old narration', '  return a + b;', '}', ''].join('\n');

  it('fails on a banned comment the branch adds', () => {
    const head = base.replace('  return', '  // works around a rounding bug\n  return');
    expect(added([change('a.ts', base, head)])).toEqual([{ path: 'a.ts', line: 3, text: '// works around a rounding bug' }]);
  });

  it('passes an old banned comment the branch did not touch, and one it re-indented or moved to another file it touched', () => {
    expect(added([change('a.ts', base, `${base}export const two = total(1, 1);\n`)])).toEqual([]);
    expect(added([change('a.ts', base, base.replace('  // old narration', '      //   old    narration'))])).toEqual([]);
    expect(added([change('a.ts', base, null), change('b.ts', null, base)])).toEqual([]);
  });

  it('passes the comments the keep-list allows', () => {
    const head = `/** The sum. */\n${base}// eslint-disable-next-line no-console -- the CLI prints\nconsole.log(total(1, 2));\n// https://example.com/vendor-limit\n`;
    expect(added([change('a.ts', base, head)])).toEqual([]);
  });

  it('fails on an old comment edited, copied into a file the branch did not touch at the base, or written twice', () => {
    expect(added([change('a.ts', base, base.replace('old narration', 'new narration'))]).map((finding) => finding.text)).toEqual(['// new narration']);
    expect(added([change('b.ts', null, base)]).map((finding) => finding.text)).toEqual(['// old narration']);
    expect(added([change('a.ts', base, base.replace('  return', '  // old narration\n  return'))]).map((finding) => finding.line)).toEqual([3]);
  });

  it('reads no generated file and no file that is not TypeScript or JavaScript', () => {
    expect(added([change('packages/domain/src/features.gen.ts', null, '// generated\nexport {};'), change('a.kt', null, '// kotlin'), change('a.md', null, '<!-- md -->')])).toEqual([]);
  });
});

describe('the proof: a diff that changes nothing but comments', () => {
  const base = [
    '// @ts-expect-error T01 a Personal is not a string',
    'const a: string = personal;',
    'export function f(x: number): number {',
    '  /* the old way',
    '     spanned lines */',
    '  // eslint-disable-next-line no-console -- the CLI prints',
    '  console.log(x);',
    '  let y = -x; // narration',
    "  return y + 'a'.length;",
    '}',
    '',
  ].join('\n');
  const proven = (head: string, path = 'a.ts', from = base): readonly string[] => unproven([change(path, from, head)]);

  it('proves a diff that only deletes or re-wraps comments', () => {
    expect(proven(base.replace('  /* the old way\n     spanned lines */\n', '').replace(' // narration', ''))).toEqual([]);
    expect(proven(base.replace('// narration', '/* narration,\n   rewrapped */'))).toEqual([]);
    expect(proven(base.replace('// narration', '// global narration'), 'a.ts', base.replace('// narration', '// eslint is slow here'))).toEqual([]);
  });

  it('refuses a planted change to the code, however small', () => {
    for (const head of [base.replace('let y', 'const y'), base.replace('-x', '+x'), base.replace("'a'", '"a"'), base.replace('y + ', 'y - '), base.replace('console.log(x);', 'console.log(x)'), `${base}f(1);\n`]) {
      expect(proven(head), head).toEqual(['a.ts: the code or a tool directive changed, not only comments']);
    }
  });

  it('refuses removing, moving or rewording a directive, whose removal changes what tsc or ESLint does', () => {
    expect(proven(base.replace('// @ts-expect-error T01 a Personal is not a string\n', ''))).toHaveLength(1);
    expect(proven(base.replace('  // eslint-disable-next-line no-console -- the CLI prints\n', ''))).toHaveLength(1);
    expect(proven(base.replace('T01 a Personal', 'T02 a Personal'))).toHaveLength(1);
    expect(proven(base.replace('  // eslint-disable-next-line no-console -- the CLI prints\n  console.log(x);\n', '  console.log(x);\n  // eslint-disable-next-line no-console -- the CLI prints\n'))).toHaveLength(1);
  });

  it('refuses a block comment whose removal joins two lines, where automatic semicolon insertion changes the code', () => {
    const from = 'export function g(x: number) {\n  return /*\n  */ x;\n}\n';
    expect(proven('export function g(x: number) {\n  return x;\n}\n', 'a.ts', from)).toHaveLength(1);
    expect(proven('export function g(x: number) {\n  return\n  x;\n}\n', 'a.ts', from)).toEqual([]);
  });

  it('proves a JSX comment deleted with the line it sat on, and refuses a change to the text React renders', () => {
    const page = ['export const P = () => (', '  <div>', '    {/* the header */}', '    <h1>Hi there</h1>', '  </div>', ');', ''].join('\n');
    expect(proven(page.replace('    {/* the header */}\n', ''), 'p.tsx', page)).toEqual([]);
    expect(proven(page.replace('Hi there', 'Hi  there'), 'p.tsx', page)).toHaveLength(1);
    expect(proven(page.replace('{/* the header */}', '{/* @ts-expect-error E07 a raw element */}'), 'p.tsx', page)).toHaveLength(1);
  });

  it('refuses deleting a JSX comment that split two texts React renders apart (Hello and world) into one it renders as "Hello world"', () => {
    const page = ['export const P = () => (', '  <p>', '    Hello', '    {/* note */}', '    world', '  </p>', ');', ''].join('\n');
    expect(proven(page.replace('    {/* note */}\n', ''), 'p.tsx', page)).toHaveLength(1);
    const inline = 'export const P = () => <p>Hello{/* c */}\n  world</p>;\n';
    expect(proven(inline.replace('{/* c */}', ''), 'p.tsx', inline)).toHaveLength(1);
    expect(proven(inline.replace('/* c */', ''), 'p.tsx', inline)).toEqual([]);
  });

  it('refuses a file the branch added, deleted or that the proof cannot read', () => {
    expect(unproven([change('b.ts', null, 'export {};'), change('c.ts', 'export {};', null), change('d.kt', 'val a = 1 // x', 'val a = 1')])).toEqual(['b.ts: added', 'c.ts: deleted', 'd.kt: not a TypeScript or JavaScript source the proof reads']);
  });

  it('holds a file and the same file with every comment but the directives stripped to one canonical form', () => {
    const stripped = base.replace('  /* the old way\n     spanned lines */\n', '\n').replace(' // narration', '');
    expect(canonical('a.ts', stripped)).toBe(canonical('a.ts', base));
    expect(canonical('a.ts', base)).toContain('#@ts-expect-error T01 a Personal is not a string');
  });
});

describe('the report and the per-folder count', () => {
  it('counts banned comments and their lines per folder, largest first', () => {
    const files: Record<string, string> = {
      'features/till/domain/a.ts': '/**\n * two\n * lines\n */\nconst a = 1;\n// one\n',
      'features/kds/ui/b.tsx': '// one\nexport const b = 1;\n/** The doc. */\nexport const c = 2;\n',
      'README.md': '<!-- not code -->',
    };
    const findings = banned(Object.keys(files), (path) => files[path] ?? '');
    expect(findings.map((finding) => `${finding.path}:${String(finding.line)}`)).toEqual(['features/till/domain/a.ts:1', 'features/till/domain/a.ts:6', 'features/kds/ui/b.tsx:1']);
    expect(perFolder(findings, 2)).toEqual([
      { folder: 'features/till', comments: 2, lines: 5 },
      { folder: 'features/kds', comments: 1, lines: 1 },
    ]);
  });
});

describe('the commands, on a git repository', () => {
  const repo = mkdtempSync(join(tmpdir(), 'makan-comments-'));
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const run = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, 'comments.ts'), ...args], { cwd: repo, encoding: 'utf8' });
  afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  write('src/a.ts', '// old narration\nexport const a = 1;\n');
  write('src/b.ts', 'export const b = 2;\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'branch');

  it('reads each changed file at the merge base and now, a rename as a delete and an add, an untracked file as added', () => {
    git('mv', 'src/b.ts', 'src/c.ts');
    git('commit', '-q', '-m', 'rename');
    write('src/d.ts', 'export {};\n');
    expect(changesSince('main', repo)).toEqual([
      { path: 'src/b.ts', base: 'export const b = 2;\n', head: null },
      { path: 'src/c.ts', base: null, head: 'export const b = 2;\n' },
      { path: 'src/d.ts', base: null, head: 'export {};\n' },
    ]);
    rmSync(join(repo, 'src/d.ts'));
    git('mv', 'src/c.ts', 'src/b.ts');
    git('commit', '-q', '-m', 'back');
  });

  it('prove passes a branch that only deletes comments and names each file that changed more', () => {
    write('src/a.ts', 'export const a = 1;\n');
    expect(run('prove', '--base', 'main').stdout).toContain('comment-only against main');
    write('src/a.ts', 'export const a = 2;\n');
    const red = run('prove', '--base', 'main');
    expect(red.status).toBe(1);
    expect(red.stdout).toContain('src/a.ts: the code or a tool directive changed, not only comments');
    git('checkout', '--', 'src/a.ts');
  });

  it('report counts per folder and list fails while a folder holds a banned comment', () => {
    expect(run('report').stdout).toMatch(/src\s+1\s+1\ntotal\s+1\s+1/);
    expect(run('list', 'src').status).toBe(1);
    write('src/a.ts', 'export const a = 1;\n');
    expect(run('list', 'src').status).toBe(0);
    git('checkout', '--', 'src/a.ts');
  });

  it('check judges the branch against the merge base of the gate\'s --base: a moved comment passes, an added one fails naming its line', () => {
    write('src/b.ts', '// old narration\nexport const b = 2;\n');
    write('src/a.ts', 'export const a = 1;\n');
    const moved = run('check', '--base', 'main');
    expect(moved.stdout).toContain('comments: no banned comment added against main');
    expect(moved.status).toBe(0);
    write('src/b.ts', '// new narration\nexport const b = 2;\n');
    const red = run('check', '--base', 'main');
    expect(red.stdout).toContain('src/b.ts:1  // new narration');
    expect(red.stdout).toContain('comments: 1 banned comment(s) added against main');
    expect(red.status).toBe(1);
    git('checkout', '--', 'src/a.ts', 'src/b.ts');
  });

  it('check reads only the base it is given: main moving on after the branch adds nothing to the branch', () => {
    git('checkout', '-q', 'main');
    write('src/e.ts', '// main narrates after the branch left\nexport const e = 5;\n');
    git('add', '.');
    git('commit', '-q', '-m', 'main moves on');
    git('checkout', '-q', 'branch');
    const ahead = run('check', '--base', 'main');
    expect(ahead.status).toBe(0);
    git('merge', '-q', '--no-edit', 'main');
    expect(run('check', '--base', 'main').status).toBe(0);
    git('reset', '-q', '--hard', 'HEAD~1');
  });

  it('check without --base judges no branch and passes, as on main; a base git cannot read is a tool error naming it', () => {
    const none = run('check');
    expect(none.stdout).toContain('comments: no --base, so no branch to judge: passed');
    expect(none.status).toBe(0);
    const missing = run('check', '--base', 'origin/main');
    expect(missing.stdout).toContain('comments: git cannot find the merge base of origin/main and HEAD');
    expect(missing.status).toBe(2);
  });
});
