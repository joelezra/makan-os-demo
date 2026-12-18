import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { isDerived } from './derived.ts';

/**
 * What a comment is, by the keep-list of rule V13 (tools/boundaries/rules.ts):
 * every kind but `banned` may stay.
 */
export type Kind = 'license' | 'doc' | 'directive' | 'url' | 'probe' | 'banned';

export interface Comment {
  readonly line: number;
  readonly text: string;
  readonly kind: Kind;
}

export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

/** A path the diff touched, with its text at the base and at head; null where the file does not exist. */
export interface Change {
  readonly path: string;
  readonly base: string | null;
  readonly head: string | null;
}

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const RULE = 'V13 (tools/boundaries/rules.ts)';

/** The TypeScript and JavaScript files the ban covers: every one but the generated files `pnpm features gen` writes. */
export const isScanned = (path: string): boolean => CODE.test(path) && !isDerived(path);

const ALLOWED_DIRECTIVES: readonly RegExp[] = [
  /^(?:\/\/|\/\*+)\s*@ts-expect-error\b[\s:]*[^\s*/]/,
  /^(?:\/\/|\/\*+)\s*eslint-disable(?:-next-line|-line)?\b.*\s--\s+\S/s,
  /^(?:\/\/|\/\*+)\s*eslint-enable\b/,
  /^(?:\/\/|\/\*+)\s*prettier-ignore\b/,
  /^(?:\/\/|\/\*+)\s*(?:istanbul|c8|v8)\s+ignore\b/,
  /^\/\/\/\s*<(?:reference|amd-module|amd-dependency)\b/,
  /@(?:vitest|jest)-environment\s/,
];

const BEHAVIOURAL: readonly RegExp[] = [
  /^(?:\/\/|\/\*+)\s*@ts-(?:expect-error|ignore|nocheck|check)\b/,
  /^(?:\/\/|\/\*+)\s*eslint-(?:disable|enable)\b/,
  /^\/\*\s*(?:eslint|eslint-env|globals?|exported)\s/,
  /^\/\*\*?\s*[#@]__(?:PURE|NO_SIDE_EFFECTS)__\s*\*\/$/,
  /^\/\*+\s*@vite-ignore\s*\*\/$/,
  /^(?:\/\/|\/\*+)\s*@jsx(?:ImportSource|Frag|Runtime)?\s/,
  /^\/\*\*[\s\S]*@(?:deprecated|public|internal|beta|alpha)\b/,
  ...ALLOWED_DIRECTIVES,
];

const isProbeHeader = (path: string, line: number, text: string): boolean => line === 1 && path.startsWith('tools/boundaries/probes/') && /^(?:\/\/|\/\*)\s*probe:/.test(text);

const isBehavioural = (path: string, line: number, text: string): boolean => BEHAVIOURAL.some((pattern) => pattern.test(text)) || isProbeHeader(path, line, text);

function scriptKind(path: string): ts.ScriptKind {
  if (path.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (path.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return /\.[cm]?js$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

function parse(path: string, text: string): ts.SourceFile {
  return ts.createSourceFile(path, text, { languageVersion: ts.ScriptTarget.ESNext, jsDocParsingMode: ts.JSDocParsingMode.ParseNone }, true, scriptKind(path));
}

const isJsDocNode = (node: ts.Node): boolean => node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;

function triviaComments(text: string, pos: number): readonly ts.CommentRange[] {
  const ranges = new Map<number, ts.CommentRange>();
  for (const range of [...(ts.getTrailingCommentRanges(text, pos) ?? []), ...(ts.getLeadingCommentRanges(text, pos) ?? [])]) ranges.set(range.pos, range);
  return [...ranges.values()].sort((a, b) => a.pos - b.pos);
}

function leadingComments(file: ts.SourceFile, leaf: ts.Node): readonly ts.CommentRange[] {
  if (leaf.kind === ts.SyntaxKind.JsxText || leaf.kind === ts.SyntaxKind.JsxTextAllWhiteSpaces || leaf.kind === ts.SyntaxKind.SyntaxList) return [];
  return triviaComments(file.text, leaf.pos);
}

function eachLeaf(file: ts.SourceFile, visit: (leaf: ts.Node) => void): void {
  const walk = (node: ts.Node): void => {
    const children = node.getChildren(file).filter((child) => !isJsDocNode(child));
    if (children.length === 0) visit(node);
    else children.forEach(walk);
  };
  walk(file);
}

const isExported = (node: ts.Node): boolean => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
const isPrivate = (node: ts.Node): boolean =>
  (ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.PrivateKeyword)) ||
  ('name' in node && node.name !== undefined && ts.isPrivateIdentifier(node.name as ts.Node));

function locallyExported(file: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier === undefined && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) names.add((element.propertyName ?? element.name).text);
    }
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) names.add(statement.expression.text);
  }
  return names;
}

function declaresAny(statement: ts.Statement, names: ReadonlySet<string>): boolean {
  if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.some((declaration) => ts.isIdentifier(declaration.name) && names.has(declaration.name.text));
  const named = ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement);
  return named && statement.name !== undefined && names.has(statement.name.text);
}

function apiDocs(file: ts.SourceFile): ReadonlySet<number> {
  const docs = new Set<number>();
  const mark = (node: ts.Node): void => {
    const last = triviaComments(file.text, node.pos).at(-1);
    if (last !== undefined && file.text.startsWith('/**', last.pos) && !file.text.startsWith('/**/', last.pos)) docs.add(last.pos);
  };
  const visit = (node: ts.Node): void => {
    mark(node);
    const skipped = new Set<ts.Node | undefined>();
    if ('initializer' in node) skipped.add(node.initializer as ts.Node | undefined);
    if ('body' in node && !(node.body !== undefined && ts.isModuleBlock(node.body as ts.Node))) skipped.add(node.body as ts.Node | undefined);
    ts.forEachChild(node, (child) => {
      if (!skipped.has(child) && !isPrivate(child)) visit(child);
    });
  };
  const exported = locallyExported(file);
  for (const statement of file.statements) {
    if (isExported(statement) || ts.isExportAssignment(statement) || declaresAny(statement, exported)) visit(statement);
  }
  return docs;
}

function kindOf(path: string, range: ts.CommentRange, text: string, line: number, docs: ReadonlySet<number>, firstToken: number): Kind {
  if (ALLOWED_DIRECTIVES.some((pattern) => pattern.test(text))) return 'directive';
  if (isProbeHeader(path, line, text)) return 'probe';
  if (range.pos < firstToken && /\b(?:copyright|licen[cs]e|spdx-license-identifier)\b/i.test(text)) return 'license';
  if (docs.has(range.pos)) return 'doc';
  if (/\bhttps?:\/\/\S/.test(text)) return 'url';
  return 'banned';
}

/** Every comment in a file, in order, each with its kind. */
export function commentsOf(path: string, text: string): readonly Comment[] {
  const file = parse(path, text);
  const docs = apiDocs(file);
  const firstToken = file.statements[0]?.getStart(file) ?? file.endOfFileToken.getStart(file);
  const comments: Comment[] = [];
  eachLeaf(file, (leaf) => {
    for (const range of leadingComments(file, leaf)) {
      const body = text.slice(range.pos, range.end);
      const line = file.getLineAndCharacterOfPosition(range.pos).line + 1;
      comments.push({ line, text: body, kind: kindOf(path, range, body, line, docs, firstToken) });
    }
  });
  return comments;
}

/** A comment's words without its markers or layout, so a re-indented or re-wrapped comment is the same comment. */
export function wordsOf(text: string): string {
  return text
    .replace(/^\/\*+|\*+\/$|^\/\/+/g, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\*+(?!\/)/, '').replace(/^\s*\/\/+/, ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanJsxText(text: string): string {
  const lines = text.split(/\r\n|\n|\r/);
  const lastFilled = lines.reduce((last, line, index) => (/[^ \t]/.test(line) ? index : last), 0);
  return lines
    .map((line, index) => {
      let trimmed = line.replace(/\t/g, ' ');
      if (index !== 0) trimmed = trimmed.replace(/^ +/, '');
      if (index !== lines.length - 1) trimmed = trimmed.replace(/ +$/, '');
      return trimmed === '' ? '' : index === lastFilled ? trimmed : `${trimmed} `;
    })
    .join('');
}

/**
 * The file as `prove` compares it: its syntax tree, every token with its text,
 * and the comments a tool reads at the token they precede; every
 * other comment and all layout left out. A JSX child that held only a comment
 * is dropped and the text on each side of it kept as its own child, as React renders it.
 */
export function canonical(path: string, text: string): string {
  const file = parse(path, text);
  const out: string[] = [];
  const directives = (leaf: ts.Node): void => {
    for (const range of leadingComments(file, leaf)) {
      const body = text.slice(range.pos, range.end);
      const line = file.getLineAndCharacterOfPosition(range.pos).line + 1;
      if (isBehavioural(path, line, body)) out.push(`#${wordsOf(body)}`);
    }
  };
  const jsxChildren = (children: ts.NodeArray<ts.JsxChild>): void => {
    let pending = '';
    const flush = (): void => {
      if (pending !== '') out.push(`${String(ts.SyntaxKind.JsxText)}:${pending}`);
      pending = '';
    };
    for (const child of children) {
      if (ts.isJsxText(child)) pending += cleanJsxText(child.text);
      else if (ts.isJsxExpression(child) && child.expression === undefined) child.getChildren(file).forEach(directives);
      else {
        flush();
        visit(child);
      }
    }
    flush();
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      out.push(`(${String(node.kind)}`);
      visit(ts.isJsxElement(node) ? node.openingElement : node.openingFragment);
      jsxChildren(node.children);
      visit(ts.isJsxElement(node) ? node.closingElement : node.closingFragment);
      out.push(')');
      return;
    }
    const children = node.getChildren(file).filter((child) => !isJsDocNode(child));
    if (children.length === 0) {
      directives(node);
      out.push(`${String(node.kind)}:${node.getText(file)}`);
      return;
    }
    out.push(`(${String(node.kind)}`);
    children.forEach(visit);
    out.push(')');
  };
  visit(file);
  return out.join('\n');
}

/** The banned comments head holds that no file the diff touched held at the base: what the branch adds. */
export function added(changes: readonly Change[]): readonly Finding[] {
  const before = new Map<string, number>();
  for (const { path, base } of changes) {
    if (base === null || !isScanned(path)) continue;
    for (const comment of commentsOf(path, base)) before.set(wordsOf(comment.text), (before.get(wordsOf(comment.text)) ?? 0) + 1);
  }
  const findings: Finding[] = [];
  for (const { path, head } of changes) {
    if (head === null || !isScanned(path)) continue;
    for (const comment of commentsOf(path, head)) {
      const words = wordsOf(comment.text);
      const left = before.get(words) ?? 0;
      if (left > 0) before.set(words, left - 1);
      else if (comment.kind === 'banned') findings.push({ path, line: comment.line, text: comment.text });
    }
  }
  return findings;
}

/** Why each changed file is not a comment-only change; empty when every one is. */
export function unproven(changes: readonly Change[]): readonly string[] {
  return changes.flatMap(({ path, base, head }) => {
    if (base === null) return [`${path}: added`];
    if (head === null) return [`${path}: deleted`];
    if (!isScanned(path)) return [`${path}: not a TypeScript or JavaScript source the proof reads`];
    return canonical(path, base) === canonical(path, head) ? [] : [`${path}: the code or a tool directive changed, not only comments`];
  });
}

/** The banned comments of each scanned file under `paths` (the whole repository when none). */
export function banned(files: readonly string[], read: (path: string) => string): readonly Finding[] {
  return files.filter(isScanned).flatMap((path) => commentsOf(path, read(path)).filter((comment) => comment.kind === 'banned').map((comment) => ({ path, line: comment.line, text: comment.text })));
}

/** Banned comments and their lines per folder, `depth` path segments deep, largest first. */
export function perFolder(findings: readonly Finding[], depth: number): readonly { readonly folder: string; readonly comments: number; readonly lines: number }[] {
  const rows = new Map<string, { comments: number; lines: number }>();
  for (const finding of findings) {
    const parts = finding.path.split('/');
    const folder = parts.length > depth ? parts.slice(0, depth).join('/') : parts.slice(0, -1).join('/') || '.';
    const row = rows.get(folder) ?? { comments: 0, lines: 0 };
    row.comments += 1;
    row.lines += finding.text.split('\n').length;
    rows.set(folder, row);
  }
  return [...rows].map(([folder, row]) => ({ folder, ...row })).sort((a, b) => b.lines - a.lines || a.folder.localeCompare(b.folder));
}

function git(args: readonly string[], cwd: string): string {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
}

const toplevel = (): string => git(['rev-parse', '--show-toplevel'], process.cwd()).trim();

/** Every file git sees, tracked and untracked, ignored ones left out. */
export function repoFiles(cwd = toplevel()): readonly string[] {
  return git(['ls-files', '--cached', '--others', '--exclude-standard'], cwd)
    .split('\n')
    .filter((path) => path !== '' && existsSync(join(cwd, path)));
}

/** The files the working tree changed against the merge base of `base` and HEAD, each at the merge base and now. */
export function changesSince(base: string, cwd = toplevel()): readonly Change[] {
  const mergeBase = git(['merge-base', base, 'HEAD'], cwd).trim();
  const tracked = git(['diff', '--name-only', '--no-renames', mergeBase], cwd).split('\n');
  const untracked = git(['ls-files', '--others', '--exclude-standard'], cwd).split('\n');
  return [...new Set([...tracked, ...untracked])]
    .filter((path) => path !== '')
    .sort()
    .map((path) => {
      const atBase = spawnSync('git', ['show', `${mergeBase}:${path}`], { cwd, encoding: 'utf8', maxBuffer: 1 << 30 });
      const now = join(cwd, path);
      return { path, base: atBase.status === 0 ? atBase.stdout : null, head: existsSync(now) ? readFileSync(now, 'utf8') : null };
    });
}

const said = (finding: Finding): string => `${finding.path}:${String(finding.line)}  ${finding.text.split('\n')[0]?.slice(0, 100) ?? ''}`;

const USAGE = `usage:
  pnpm comments report [--depth <n>] [path...]  banned comments per folder, largest first
  pnpm comments list <path...>                  every banned comment under the paths; fails when there is one
  pnpm comments check [--base <ref>]            fails on a banned comment the branch adds against its merge base with ref (the gate's static tier)
  pnpm comments prove --base <ref>              fails unless the branch changed only comments`;

function main(argv: readonly string[]): number {
  const [command = '', ...rest] = argv;
  const flag = (name: string): string | undefined => {
    const at = rest.indexOf(name);
    return at === -1 ? undefined : rest[at + 1];
  };
  const paths = rest.filter((arg, index) => !arg.startsWith('--') && !rest[index - 1]?.startsWith('--'));
  const under = (path: string): boolean => paths.length === 0 || paths.some((prefix) => path === prefix || path.startsWith(`${prefix.replace(/\/$/, '')}/`));
  const root = toplevel();
  const read = (path: string): string => readFileSync(join(root, path), 'utf8');
  switch (command) {
    case 'report': {
      const depth = Number(flag('--depth') ?? (paths.length === 0 ? 2 : Math.max(...paths.map((path) => path.split('/').filter(Boolean).length)) + 1));
      const findings = banned(repoFiles(root).filter(under), read);
      const rows = perFolder(findings, depth);
      const width = Math.max(6, ...rows.map((row) => row.folder.length));
      process.stdout.write(`${'folder'.padEnd(width)}  comments  lines\n`);
      for (const row of rows) process.stdout.write(`${row.folder.padEnd(width)}  ${String(row.comments).padStart(8)}  ${String(row.lines).padStart(5)}\n`);
      const lines = rows.reduce((sum, row) => sum + row.lines, 0);
      process.stdout.write(`${'total'.padEnd(width)}  ${String(findings.length).padStart(8)}  ${String(lines).padStart(5)}\n`);
      return 0;
    }
    case 'list': {
      if (paths.length === 0) break;
      const findings = banned(repoFiles(root).filter(under), read);
      for (const finding of findings) process.stdout.write(`${said(finding)}\n`);
      process.stdout.write(`comments: ${String(findings.length)} banned comment(s) under ${paths.join(' ')} (${RULE})\n`);
      return findings.length === 0 ? 0 : 1;
    }
    case 'check': {
      const base = flag('--base');
      if (base === undefined) {
        process.stdout.write('comments: no --base, so no branch to judge: passed\n');
        return 0;
      }
      if (spawnSync('git', ['merge-base', base, 'HEAD'], { cwd: root }).status !== 0) {
        process.stdout.write(`comments: git cannot find the merge base of ${base} and HEAD\n`);
        return 2;
      }
      const findings = added(changesSince(base, root));
      for (const finding of findings) process.stdout.write(`${said(finding)}\n`);
      process.stdout.write(findings.length === 0 ? `comments: no banned comment added against ${base}\n` : `comments: ${String(findings.length)} banned comment(s) added against ${base}; say it in a name, a type or a test (${RULE})\n`);
      return findings.length === 0 ? 0 : 1;
    }
    case 'prove': {
      const base = flag('--base');
      if (base === undefined) break;
      const problems = unproven(changesSince(base, root));
      for (const problem of problems) process.stdout.write(`${problem}\n`);
      process.stdout.write(problems.length === 0 ? `comments: comment-only against ${base}: every changed file has the same code and directives\n` : `comments: ${String(problems.length)} file(s) changed more than comments against ${base}\n`);
      return problems.length === 0 ? 0 : 1;
    }
  }
  process.stderr.write(`${USAGE}\n`);
  return 2;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
