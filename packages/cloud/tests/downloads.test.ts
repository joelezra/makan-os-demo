import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { strFromU8, unzipSync } from 'fflate';
import { z } from 'zod';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { GROUP_KIND, GroupId, RecordId, buildRegistry, declareFeature, deciderFor, defineDownload, defineEvent, defineFeature, defineProjection, defineSeam, type AnySeam, type ProjectionsReader } from '@makan/contracts';
import { mountDownloadRoutes, workbook } from '../src/http/downloads.ts';
import type { GroupRuntime } from '../src/runtime/group-runtime.ts';

interface PrintAdapter {
  print(ref: string): Promise<boolean>;
}
const printer = defineSeam<PrintAdapter>()('printer', ['printed']);

const SlipKept = defineEvent({ kind: 'slip kept', version: 1, intent: 'A slip was kept.', payload: z.object({ ref: RecordId }), traits: GROUP_KIND });
const slips = defineProjection({
  name: 'slips',
  intent: 'Each slip kept.',
  consumes: [SlipKept],
  row: z.object({ ref: RecordId, done: z.boolean() }),
  query: z.object({ ref: RecordId.optional() }),
  keyOf: (event) => event.payload.ref,
  apply: (_row, event) => ({ ref: event.payload.ref, done: true }),
});
const names = defineProjection({ name: 'slip-names', intent: 'A slip name.', consumes: [SlipKept], row: z.object({ name: z.string() }), keyOf: (event) => event.payload.ref, apply: () => ({ name: 'Slip A' }) });

const slipDownload = defineDownload({
  name: 'slip',
  intent: 'A slip as a file.',
  projection: slips,
  seam: printer,
  refuses: ['slip not done'],
  async render(row, { adapter, read, madeAt }) {
    if (row.ref.endsWith('0')) return { refused: 'slip not done', detail: { ref: row.ref } };
    if (!(await adapter.print(row.ref))) return { unavailable: 'printer down' };
    const named = await read(names, row.ref);
    return { fileName: 'slip one.xlsx', sheets: [{ name: 'Slip', rows: [['Name', named?.name ?? null], ['Made at', madeAt], ['Total', { sen: 12_345 }], ['Count', 3]] }] };
  },
});

const declared = declareFeature([] as const, [SlipKept] as const)({ name: 'slipping', pillar: 'none', intent: 'Slips.', commands: {}, events: { 'slip kept': SlipKept } });
const feature = defineFeature(declared, { decider: deciderFor<typeof declared>().define({}), records: [], projections: [slips, names], processes: [], seams: [printer], downloads: [slipDownload], consumes: [] });
const registry = buildRegistry([feature]);

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000000a1');
const refOf = (tail: string) => `0192a1b2-0000-7000-8000-00000000000${tail}`;

function app(options: { adapter?: { name: string; adapter: PrintAdapter } | undefined; rows?: readonly object[] } = {}) {
  const hono = new Hono();
  const runtime = {
    registry,
    query: (_group: unknown, _actor: unknown, _feature: string, _projection: string, query: unknown) =>
      Promise.resolve({ outcome: 'rows' as const, projection: slips, rows: options.rows ?? [{ ref: (query as { ref?: string }).ref, done: true }] }),
  } as unknown as Pick<GroupRuntime, 'query' | 'registry'>;
  const projections = { get: () => Promise.resolve({ name: 'Slip A' }), list: () => Promise.resolve([]) } as unknown as ProjectionsReader;
  const running = 'adapter' in options ? options.adapter : { name: 'real', adapter: { print: (ref: string) => Promise.resolve(!ref.endsWith('9')) } };
  mountDownloadRoutes(hono, {
    downloads: registry.downloads(),
    adapterOf: (seam: AnySeam) => (seam.name === printer.name ? running : undefined),
    runtime,
    projections,
    authenticate: () => Promise.resolve({ actor: { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' } }),
    clock: () => '2026-11-02T03:04:05.000Z',
  } as unknown as Parameters<typeof mountDownloadRoutes>[1]);
  return hono;
}

const get = (hono: Hono, path: string) => hono.request(`/api/g/${groupId}${path}`);

describe('download route', () => {
  it('answers the workbook as an attachment, never cached', async () => {
    const response = await get(app(), `/slipping/download/slip?ref=${refOf('1')}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="slip-one.xlsx"');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml'] ?? new Uint8Array());
    expect(sheet).toContain('<t xml:space="preserve">Slip A</t>');
    expect(sheet).toContain('<c r="B3" s="1"><v>123.45</v></c>');
    expect(sheet).toContain('<c r="B4"><v>3</v></c>');
    expect(strFromU8(files['xl/workbook.xml'] ?? new Uint8Array())).toContain('<sheet name="Slip" sheetId="1" r:id="rId1"/>');
  });

  it('answers 409 with what is missing for a refusal, and 503 when the adapter cannot make it', async () => {
    const refused = await get(app(), `/slipping/download/slip?ref=${refOf('0')}`);
    expect(refused.status).toBe(409);
    expect(JSON.stringify(await refused.json())).toContain('slip not done');
    const unavailable = await get(app(), `/slipping/download/slip?ref=${refOf('9')}`);
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ unavailable: 'printer down' });
  });

  it('answers 404 for an unknown download, a query naming no single row, or a seam the cloud runs no adapter for', async () => {
    expect((await get(app(), `/slipping/download/nothing?ref=${refOf('1')}`)).status).toBe(404);
    expect((await get(app({ rows: [] }), `/slipping/download/slip`)).status).toBe(404);
    expect((await get(app({ rows: [{ ref: refOf('1') }, { ref: refOf('2') }] }), `/slipping/download/slip`)).status).toBe(404);
    expect((await get(app({ adapter: { name: 'off', adapter: { print: () => Promise.resolve(true) } } }), `/slipping/download/slip?ref=${refOf('1')}`)).status).toBe(404);
  });
});

describe('workbook', () => {
  it('escapes text and names the sheets', () => {
    const files = unzipSync(workbook([{ name: 'A & B', rows: [['<x>', null, 1]] }]));
    expect(strFromU8(files['xl/workbook.xml'] ?? new Uint8Array())).toContain('name="A &amp; B"');
    expect(strFromU8(files['xl/worksheets/sheet1.xml'] ?? new Uint8Array())).toContain('<t xml:space="preserve">&lt;x&gt;</t></is></c><c r="C1"><v>1</v></c>');
  });
});
