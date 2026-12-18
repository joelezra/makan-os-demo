import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { repoFiles } from './repo.ts';

/**
 * V11 (R1 of the nightly reconcile spec, T1.6): in a station event store
 * adapter, only `forget` removes an event; the emulator's `reset` is a test
 * control, not the adapter. The paths it reads, and its blind spots, are the
 * rule text in tools/boundaries/rules.ts; removals.test.ts holds one case per
 * path. Whatever this cannot read, the run-time invariant every adapter runs
 * (seams/station-event-store/port/tests/never-deletes.ts) sees.
 */
const ADAPTERS = /^seams\/station-event-store\/(emulator|device)\/(?!.*\btests\/).*\.tsx?$/;
const NATIVE = /^(?:packages\/hardware-android\/(?!.*\btests?\/).*\.(?:kt|java|sql)|seams\/station-event-store\/(?!.*\btests\/).*\.sql)$/;
/** The native station event store: Kotlin and Java under an `eventstore` package of packages/hardware-android. */
const NATIVE_STORE = /^packages\/hardware-android\/(?!.*\btests?\/).*\/eventstore\/.*\.(?:kt|java)$/;
const EMULATOR = /^seams\/station-event-store\/emulator\//;
const allowedIn = (file: string): ReadonlySet<string> => new Set(EMULATOR.test(file) ? ['forget', 'reset'] : ['forget']);

/** Stands in for a substituted, non-literal part of a statement. */
const HOLE = '\u0000';
/** A name, bare or quoted in any of SQLite's four ways ("x", 'x', `x`, [x]). */
const quoted = (name: string): string => String.raw`(?:${name}|"${name}"|'${name}'|\x60${name}\x60|\[${name}\])`;
/** The events table, bare or quoted, schema-qualified or not (`events`, "events", main.events, "main"."events", [main].[events]), or a substituted table. */
const EVENTS = String.raw`(?:\s+(?:${quoted(String.raw`\w+`)}\s*\.\s*)?${quoted('events')}(?![\w.])|\s*${HOLE})`;
const STATEMENTS = [
  String.raw`\b(?:DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?)${EVENTS}`,
  String.raw`\bALTER\s+TABLE${EVENTS}\s+(?:RENAME|DROP)\b`,
  // Swapping another table in under the events name.
  String.raw`\bRENAME\s+TO${EVENTS}`,
  String.raw`\bINSERT\b[^;]*?\bINTO${EVENTS}[^;]*?\bON\s+CONFLICT\b[^;]*?\bDO\s+UPDATE\b`,
  // A foreign key on the events table that deletes or rewrites its rows when another row goes.
  String.raw`\b(?:CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|ALTER\s+TABLE)${EVENTS}[^;]*?\bON\s+(?:DELETE|UPDATE)\s+(?:CASCADE|SET\s+NULL|SET\s+DEFAULT)\b`,
  // Whole-file paths: a copy to swap in, another database to swap from, a hand-edited schema, a journal or sync setting that loses committed events.
  String.raw`\bVACUUM\b[^;]*?\bINTO\b`,
  String.raw`\bATTACH\b`,
  String.raw`\bPRAGMA\s+(?:${quoted(String.raw`\w+`)}\s*\.\s*)?(?:${quoted('writable_schema')}|${quoted('journal_mode')}\s*(?:=|\()\s*['"]?(?:OFF|MEMORY)\b|${quoted('synchronous')}\s*(?:=|\()\s*['"]?(?:OFF|0|NO|FALSE)\b)`,
].map((source) => new RegExp(source, 'gi'));
const DROPS = new Set(['splice', 'pop', 'shift', 'delete', 'clear', 'fill', 'copyWithin', 'deleteProperty']);
/** File calls that remove or overwrite a file (node:fs, expo-file-system, expo-sqlite), by name, on any object or bare. */
const FILE_DROPS = new Set(['unlink', 'unlinkSync', 'rm', 'rmSync', 'rmdir', 'rmdirSync', 'truncate', 'truncateSync', 'ftruncate', 'ftruncateSync', 'writeFile', 'writeFileSync', 'rename', 'renameSync', 'copyFile', 'copyFileSync', 'cp', 'cpSync', 'createWriteStream', 'deleteAsync', 'moveAsync', 'copyAsync', 'writeAsStringAsync', 'deleteDatabase', 'deleteDatabaseAsync', 'deleteDatabaseSync']);
/** Opening a file with a flag that truncates or writes in place ('w', 'w+', 'r+', ...); 'r' and 'a' keep what is there. */
const OPENS = new Set(['open', 'openSync']);
const WRITES_IN_PLACE = /[w+]/;

export interface Removal {
  readonly file: string;
  readonly line: number;
  readonly what: string;
}

/** Every removal statement in `text`, with its offset; a substituted part reads as `${...}`. */
function statements(text: string): readonly { readonly at: number; readonly what: string }[] {
  return STATEMENTS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => ({ at: match.index, what: match[0].replaceAll(HOLE, '${...}') })));
}

const nameOf = (node: ts.Node): string | undefined => {
  if ((ts.isMethodDeclaration(node) || ts.isPropertyAssignment(node) || ts.isFunctionDeclaration(node)) && node.name !== undefined && ts.isIdentifier(node.name)) return node.name.text;
  return undefined;
};

const isConcat = (node: ts.Node): node is ts.BinaryExpression => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;

/** A string expression as one text: literals as written, every other part a HOLE. */
function flatten(node: ts.Node): string {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => HOLE + span.literal.text).join('');
  if (ts.isParenthesizedExpression(node)) return flatten(node.expression);
  if (isConcat(node)) return flatten(node.left) + flatten(node.right);
  return HOLE;
}

/** The node a string expression sits in, past any parentheses around it. */
function outside(node: ts.Node): ts.Node {
  let parent = node.parent;
  while (ts.isParenthesizedExpression(parent)) parent = parent.parent;
  return parent;
}

const isAssignment = (kind: ts.SyntaxKind): boolean => kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
const memberName = (node: ts.Expression): string | undefined => {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return undefined;
};

/** The name a call reaches: `x.name()`, `x['name']()`, a bare `name()`, or the method under `.call` and `.apply`. */
function calledName(callee: ts.Expression): string | undefined {
  if (ts.isIdentifier(callee)) return callee.text;
  const name = memberName(callee);
  if ((name === 'call' || name === 'apply') && (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee))) return memberName(callee.expression) ?? name;
  return name;
}

function scriptRemovals(file: string, text: string): readonly Removal[] {
  const found: Removal[] = [];
  const allowedNames = allowedIn(file);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node, inside: boolean): void => {
    const allowed = inside || allowedNames.has(nameOf(node) ?? '');
    const at = () => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    if (!allowed) {
      // A string expression is read whole, at the top of its concatenation, so a statement split across + or ${} is one statement.
      const stringy = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node) || isConcat(node);
      const top = !ts.isSourceFile(node) && !isConcat(outside(node));
      if (stringy && top) for (const { what } of statements(flatten(node))) found.push({ file, line: at(), what });
      if (ts.isCallExpression(node)) {
        const name = calledName(node.expression);
        if (name !== undefined && (DROPS.has(name) || FILE_DROPS.has(name))) found.push({ file, line: at(), what: `${name}()` });
        const flag = node.arguments[1];
        if (name !== undefined && OPENS.has(name) && flag !== undefined && (!ts.isStringLiteralLike(flag) || WRITES_IN_PLACE.test(flag.text))) found.push({ file, line: at(), what: `${name}() to write` });
      }
      if (ts.isDeleteExpression(node)) found.push({ file, line: at(), what: 'delete' });
      if (ts.isBinaryExpression(node) && isAssignment(node.operatorToken.kind)) {
        if (memberName(node.left) === 'length') found.push({ file, line: at(), what: `.length ${node.operatorToken.getText(source)}` });
        // A slot overwritten by index; a record written by a literal name is not a slot.
        if (ts.isElementAccessExpression(node.left) && !ts.isStringLiteralLike(node.left.argumentExpression)) found.push({ file, line: at(), what: '[index] =' });
      }
      if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && memberName(node.operand) === 'length') found.push({ file, line: at(), what: '.length ++/--' });
    }
    ts.forEachChild(node, (child) => {
      visit(child, allowed);
    });
  };
  visit(source, false);
  return found;
}

/** Android's SQLiteDatabase calls on the events table, and dropping the whole database. */
const NATIVE_CALLS = [
  String.raw`\.(?:delete|update|replace|replaceOrThrow)\s*\(\s*"events"`,
  String.raw`\bCONFLICT_REPLACE\b`,
  String.raw`\bdeleteDatabase\s*\(`,
].map((source) => new RegExp(source, 'g'));
/** In the native event store: SQLiteDatabase calls on a table passed in, removing or overwriting a file, and removing from or overwriting a collection. */
const NATIVE_STORE_CALLS = [
  String.raw`\.(?:update|replace|replaceOrThrow)\s*\(\s*[A-Za-z_]\w*\s*,`,
  String.raw`\.(?:delete|deleteRecursively|deleteOnExit|deleteIfExists|writeBytes|writeText|renameTo|setLength|truncate|move|remove|removeAt|removeAll|removeIf|removeFirst|removeLast|retainAll|clear|set|fill)\s*[({]`,
  String.raw`\bFileOutputStream\s*\(`,
  String.raw`\b\w+\s*\[[^\]\n]+\]\s*=(?!=)`,
].map((source) => new RegExp(source, 'g'));

/**
 * Kotlin, Java and SQL: the statements in the whole text, with Kotlin's `$name`
 * and `${...}` read as substitutions, adjacent literals joined (`"A " + "B"`)
 * and a literal joined to a value (`"A " + table`) read as a substitution.
 */
function nativeRemovals(file: string, text: string): readonly Removal[] {
  const pad = (part: string, by: string) => by.padEnd(part.length, ' ');
  const substituted = text
    .replaceAll(/\$\{[^}\n]*\}|\$[A-Za-z_]\w*/g, (part) => pad(part, HOLE))
    .replaceAll(/"\s*\+\s*"/g, (part) => pad(part, ''))
    .replaceAll(/"\s*\+\s*[A-Za-z_][\w.]*/g, (part) => pad(part, HOLE));
  const lineAt = (offset: number) => text.slice(0, offset).split('\n').length;
  const calls = [...NATIVE_CALLS, ...(NATIVE_STORE.test(file) ? NATIVE_STORE_CALLS : [])];
  return [...statements(substituted), ...calls.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => ({ at: match.index, what: match[0] })))].map(({ at, what }) => ({ file, line: lineAt(at), what }));
}

/** Every removal in the station event store adapters under `root` that sits outside `forget`. */
export function removals(root: string, files: readonly string[] = repoFiles(root)): readonly Removal[] {
  return files.flatMap((file) => {
    if (ADAPTERS.test(file)) return scriptRemovals(file, readFileSync(join(root, file), 'utf8'));
    if (NATIVE.test(file)) return nativeRemovals(file, readFileSync(join(root, file), 'utf8'));
    return [];
  });
}
