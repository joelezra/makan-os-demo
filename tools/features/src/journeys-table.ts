import { createHash } from 'node:crypto';

/**
 * The Journeys table of fnb-pos docs/spec/mvp.md, the one place a journey's
 * id and text are written. fnb-pos is private, so CI cannot read it:
 * `pnpm features journeys:sync` vendors the table's exact lines here
 * (../journeys.fnb-pos.txt), stamped with the fnb-pos commit and the sha256
 * of those lines, and everything else (the journey list `pnpm features
 * check` counts, ../journeys.gen.json) is read from that copy. A copy edited
 * by hand no longer matches its hash and is refused.
 */
/** Where a person sees a journey (the Surface column) and who does (the User column): `none` with `none` when no one does. */
const SURFACES = ['unattended station', 'KDS display', 'command center', 'customer page', 'member page', 'none'] as const;
export type Surface = (typeof SURFACES)[number];
const USERS = ['customer', 'cook', 'outlet staff', 'outlet manager', 'warehouse manager', 'owner', 'finance', 'analyst', 'our own staff', 'none'] as const;
export type User = (typeof USERS)[number];

/** A journey a person sees on a screen, or one no one does. */
type Seen = { readonly surface: Exclude<Surface, 'none'>; readonly user: Exclude<User, 'none'> } | { readonly surface: 'none'; readonly user: 'none' };

interface Named {
  readonly id: string;
  readonly name: string;
}

/** A row of the table; with the Surface and User columns it carries both, never one alone. */
export type Journey = (Named & { readonly surface?: undefined; readonly user?: undefined }) | (Named & Seen);

/** A row whose rests-on cell starts with "Proposed:": not approved yet, so no recipe is asked to prove it. */
export type ProposedJourney = Journey & { readonly restsOn: string };

export interface JourneyTable {
  /** The table has the Surface and User columns, so every journey in it carries both. */
  readonly surfaces: boolean;
  readonly approved: readonly Journey[];
  readonly proposed: readonly ProposedJourney[];
}

export interface Vendored {
  /** The full fnb-pos commit sha the table was read at. */
  readonly commit: string;
  /** The table's lines, header included, exactly as fnb-pos holds them. */
  readonly table: string;
}

export const JOURNEY_ID = /^([a-z][a-z0-9-]*)\.[a-z0-9]+(-[a-z0-9]+)*$/;
const SOURCE = { repo: 'joelezra/fnb-pos', path: 'docs/spec/mvp.md', heading: '### Journeys' } as const;
/** The table's two shapes: three columns, or those and Surface and User. */
const SHAPES = [
  { surfaces: false, header: ['| Id | Journey | Rests on |', '| --- | --- | --- |'], cells: 3, names: 'three cells (id, journey, rests on)' },
  { surfaces: true, header: ['| Id | Journey | Rests on | Surface | User |', '| --- | --- | --- | --- | --- |'], cells: 5, names: 'five cells (id, journey, rests on, surface, user)' },
] as const;

/** The one table under "### Journeys" in mvp.md, up to the next heading. */
export function tableOf(mvp: string): string {
  const lines = mvp.split('\n');
  const start = lines.indexOf(SOURCE.heading);
  if (start === -1) throw new Error(`${SOURCE.path}: no "${SOURCE.heading}" heading`);
  const end = lines.findIndex((line, i) => i > start && line.startsWith('#'));
  const section = lines.slice(start + 1, end === -1 ? undefined : end);
  const tables: string[][] = [];
  section.forEach((line, i) => {
    if (!line.startsWith('|')) return;
    if (section[i - 1]?.startsWith('|') === true) tables.at(-1)?.push(line);
    else tables.push([line]);
  });
  const [table, ...more] = tables;
  if (table === undefined) throw new Error(`${SOURCE.path} "${SOURCE.heading}": no table`);
  if (more.length > 0) throw new Error(`${SOURCE.path} "${SOURCE.heading}": ${String(tables.length)} tables, expected one`);
  return table.join('\n');
}

/**
 * Each row as three cells (id alone in backticks, journey, rests on), or five with surface and user when the header
 * has them; any other shape is refused with its line, counted from the header.
 */
export function parseTable(table: string): JourneyTable {
  const lines = table.split('\n');
  const at = (n: number, message: string) => new Error(`Journeys table, line ${String(n)}: ${message}`);
  const shape = SHAPES.find(({ header }) => header[0] === lines[0]);
  if (shape === undefined) throw at(1, `the header is ${SHAPES.map(({ header }) => `'${header[0]}'`).join(' or ')}, not '${lines[0] ?? ''}'`);
  if (lines[1] !== shape.header[1]) throw at(2, `the header is '${shape.header[1]}', not '${lines[1] ?? ''}'`);
  const approved: Journey[] = [];
  const proposed: ProposedJourney[] = [];
  const seen = new Set<string>();
  lines.slice(shape.header.length).forEach((line, i) => {
    const n = i + shape.header.length + 1;
    const cells = cellsOf(line);
    if (cells.length !== shape.cells) throw at(n, `a row has ${shape.names}, this one has ${String(cells.length)}`);
    const [idCell = '', name = '', restsOn = '', surface = '', user = ''] = cells;
    const id = /^`([^`]+)`$/.exec(idCell)?.[1];
    if (id === undefined) throw at(n, `the id cell is the id alone in backticks, not '${idCell}'`);
    if (!JOURNEY_ID.test(id)) throw at(n, `'${id}' is not <feature>.<journey> in lower-case words`);
    if (name === '') throw at(n, 'the journey cell is empty');
    if (seen.has(id)) throw at(n, `'${id}' is listed twice`);
    seen.add(id);
    const journey: Journey = shape.surfaces ? { id, name, ...seenOf(surface, user, (message) => at(n, `'${id}' ${message}`)) } : { id, name };
    if (restsOn.startsWith('Proposed:')) proposed.push({ ...journey, restsOn });
    else approved.push(journey);
  });
  return { surfaces: shape.surfaces, approved, proposed };
}

const isSurface = (cell: string): cell is Surface => (SURFACES as readonly string[]).includes(cell);
const isUser = (cell: string): cell is User => (USERS as readonly string[]).includes(cell);

/** A row's surface and user cells: each one of its list, and `none` only with `none`. */
function seenOf(surface: string, user: string, refuse: (message: string) => Error): Seen {
  if (!isSurface(surface)) throw refuse(`has the surface '${surface}', not one of ${SURFACES.join(', ')}`);
  if (!isUser(user)) throw refuse(`has the user '${user}', not one of ${USERS.join(', ')}`);
  if (surface === 'none' && user === 'none') return { surface, user };
  if (surface === 'none' || user === 'none') throw refuse(`has the surface '${surface}' and the user '${user}': none goes only with none`);
  return { surface, user };
}

/** `| a | b \| c |` -> ['a', 'b | c']; a line not framed by pipes has no cells. */
function cellsOf(line: string): readonly string[] {
  if (!line.startsWith('|') || !line.endsWith('|') || line.endsWith('\\|')) return [];
  return line
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|'));
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const STAMP = /^fnb-pos ([0-9a-f]{40}) docs\/spec\/mvp\.md "### Journeys"$/;
const HASH = /^sha256 ([0-9a-f]{64})$/;
const NOTE = 'Written by `pnpm features journeys:sync`. Never edit it: change the table in fnb-pos, merge, then sync.';

/** The vendored copy: the stamp, the table's hash, a note, a blank line, then the table. */
export function vendored({ commit, table }: Vendored): string {
  return [`fnb-pos ${commit} ${SOURCE.path} "${SOURCE.heading}"`, `sha256 ${sha256(table)}`, NOTE, '', table, ''].join('\n');
}

export function parseVendored(text: string): Vendored {
  const file = 'tools/features/journeys.fnb-pos.txt';
  const [stamp = '', hash = '', , blank, ...rest] = text.split('\n');
  const commit = STAMP.exec(stamp)?.[1];
  if (commit === undefined) throw new Error(`${file} line 1: not 'fnb-pos <full commit sha> docs/spec/mvp.md "### Journeys"'; run \`pnpm features journeys:sync\``);
  const recorded = HASH.exec(hash)?.[1];
  if (recorded === undefined || blank !== '' || rest.at(-1) !== '') throw new Error(`${file}: not the shape \`pnpm features journeys:sync\` writes; run it again`);
  const table = rest.slice(0, -1).join('\n');
  if (sha256(table) !== recorded) throw new Error(`${file}: the table was edited by hand (its sha256 differs from the stamp); change it in fnb-pos, merge, then run \`pnpm features journeys:sync\``);
  return { commit, table };
}

/** tools/features/journeys.gen.json: the vendored table as data, for readers outside this tool. */
export function journeysGenJson(copy: Vendored): string {
  const { approved, proposed } = parseTable(copy.table);
  const list = (items: readonly object[]) => (items.length === 0 ? '[]' : `[\n${items.map((item) => `    ${JSON.stringify(item)}`).join(',\n')}\n  ]`);
  return [
    '{',
    `  "//": ${JSON.stringify('GENERATED by `pnpm features gen` from tools/features/journeys.fnb-pos.txt, the Journeys table of fnb-pos docs/spec/mvp.md that `pnpm features journeys:sync` vendors. Do not edit: `pnpm features check` (F02) fails when it differs. A proposed journey is not approved yet and no recipe is asked to prove it.')},`,
    `  "source": ${JSON.stringify({ repo: SOURCE.repo, path: SOURCE.path, commit: copy.commit })},`,
    `  "approved": ${list(approved)},`,
    `  "proposed": ${list(proposed)}`,
    '}',
    '',
  ].join('\n');
}
