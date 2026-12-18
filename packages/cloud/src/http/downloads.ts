import type { Hono } from 'hono';
import { strToU8, zipSync } from 'fflate';
import { GroupId, type AnyDownload, type AnySeam, type DownloadCell, type DownloadSheet, type ProjectionsReader } from '@makan/contracts';
import type { Authenticate } from '../auth/actor.ts';
import type { GroupRuntime } from '../runtime/group-runtime.ts';
import { respond } from './commands.ts';
import { queryOf } from './queries.ts';
import type { RunningAdapterOf } from './webhooks.ts';

const OFF = 'off';

/**
 * GET /api/g/:groupId/:feature/download/:download?field=value...: a file made
 * from one row of the download's projection (kit/download.ts). The query's
 * fields are read as a read of that projection reads them, and the row comes
 * through the runtime's own read, so only staff who may list the projection,
 * within the stock locations they hold, take the file.
 *
 *   404   no such download, the cloud runs no adapter or `off` for its seam (a download with no seam always runs), or the query names no single row
 *   409   `refused`: the row cannot make a file yet, with what is missing
 *   503   `unavailable`: the adapter could not make it
 *   200   the workbook, an attachment, never cached
 *
 * `read` reads only the download's own feature's projections, in the caller's group.
 */
export function mountDownloadRoutes(
  app: Hono,
  deps: {
    readonly downloads: readonly { readonly feature: string; readonly download: AnyDownload }[];
    readonly adapterOf: RunningAdapterOf;
    readonly runtime: Pick<GroupRuntime, 'query' | 'registry'>;
    readonly projections: ProjectionsReader;
    readonly authenticate: Authenticate;
    readonly clock?: () => string;
  },
): void {
  const { adapterOf, runtime, projections, authenticate } = deps;
  const clock = deps.clock ?? (() => new Date().toISOString());
  const running = (seam: AnySeam | null) => {
    if (seam === null) return { name: 'none', adapter: undefined };
    const found = adapterOf(seam);
    return found === undefined || found.name === OFF ? undefined : found;
  };
  if (!deps.downloads.some(({ download }) => running(download.seam) !== undefined)) return;
  const byName = new Map(deps.downloads.map((entry) => [`${entry.feature}/${entry.download.name}`, entry]));
  app.get('/api/g/:groupId/:feature/download/:download', async (c) => {
    const { feature, download: name } = c.req.param();
    const op = `download ${name}`;
    c.header('cache-control', 'private, no-store');
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    if (!groupId.success) return respond(c, { outcome: 'invalid', issues: [{ path: 'groupId', message: 'a group id is a UUID' }] }, feature, op);
    const entry = byName.get(`${feature}/${name}`);
    const adapter = entry === undefined ? undefined : running(entry.download.seam);
    if (entry === undefined || adapter === undefined) return c.json({ error: 'no such download' }, 404);
    const caller = await authenticate(c.req.raw, groupId.data);
    if ('refused' in caller) return respond(c, { outcome: 'unauthenticated', refusal: caller.refused }, feature, op);
    const { download } = entry;
    const result = await runtime.query(groupId.data, caller.actor, feature, download.projection.name, queryOf(download.projection.query, c.req.query()));
    if (result.outcome !== 'rows') return respond(c, result, feature, op);
    const [row, ...more] = result.rows;
    if (row === undefined || more.length > 0) return c.json({ error: 'no single row' }, 404);
    const own = runtime.registry.feature(feature)?.projections ?? [];
    const answer = await download.render(row, {
      ...(adapter.adapter !== undefined && { adapter: adapter.adapter }),
      madeAt: clock(),
      read: async (projection, key) => {
        if (!own.includes(projection)) throw new Error(`download ${name}: reads '${projection.name}', not a projection of ${feature}`);
        return projections.get(projection, groupId.data, key);
      },
    });
    if ('refused' in answer) return respond(c, { outcome: 'refused', refusal: answer.refused, ...(answer.detail !== undefined && { detail: answer.detail }) }, feature, op);
    if ('unavailable' in answer) return c.json({ unavailable: answer.unavailable }, 503);
    c.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    c.header('content-disposition', `attachment; filename="${answer.fileName.replace(/[^A-Za-z0-9._-]/g, '-')}"`);
    return c.body(workbook(answer.sheets));
  });
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const column = (at: number): string => (at < 26 ? String.fromCharCode(65 + at) : column(Math.floor(at / 26) - 1) + String.fromCharCode(65 + (at % 26)));

function cell(value: DownloadCell, ref: string): string {
  if (value === null) return '';
  if (typeof value === 'string') return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
  if (typeof value === 'number') return `<c r="${ref}"><v>${String(value)}</v></c>`;
  return `<c r="${ref}" s="1"><v>${(value.sen / 100).toFixed(2)}</v></c>`;
}

function sheetXml(sheet: DownloadSheet): string {
  const rows = sheet.rows.map((cells, at) => `<row r="${String(at + 1)}">${cells.map((value, col) => cell(value, `${column(col)}${String(at + 1)}`)).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
}

/** The sheets as an .xlsx workbook: inline text, numbers as they are, and amounts in sen written in ringgit to two decimals. */
export function workbook(sheets: readonly DownloadSheet[]): Uint8Array<ArrayBuffer> {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const names = sheets.map((sheet, at) => escape(sheet.name.slice(0, 31) || `Sheet${String(at + 1)}`));
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, at) => `<Override PartName="/xl/worksheets/sheet${String(at + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    ),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${names.map((sheetName, at) => `<sheet name="${sheetName}" sheetId="${String(at + 1)}" r:id="rId${String(at + 1)}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, at) => `<Relationship Id="rId${String(at + 1)}" Type="${rel}/worksheet" Target="worksheets/sheet${String(at + 1)}.xml"/>`).join('')}<Relationship Id="rId${String(sheets.length + 1)}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${main}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ),
  };
  sheets.forEach((sheet, at) => {
    files[`xl/worksheets/sheet${String(at + 1)}.xml`] = strToU8(sheetXml(sheet));
  });
  return new Uint8Array(zipSync(files));
}
