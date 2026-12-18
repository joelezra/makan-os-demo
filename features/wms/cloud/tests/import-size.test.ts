import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '@makan/cloud';
import { feature as wms } from '../../domain/index.ts';
import { MOST_IMPORT_ROWS } from '../../domain/values.ts';

vi.setConfig({ testTimeout: 180_000, hookTimeout: 15_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const OPS_TOKEN = 'ops-token-for-tests-0000000000000000';
const STAFF_TOKEN = 'staff-token-for-tests-00000000000000';
const MiB = 1024 * 1024;
const IMPORT = `/api/g/${groupId}/wms/import-stock-lists`;
const declaredBytes = () => wms.commands['import stock lists'].command.maxBodyBytes;

let cloud: Cloud;

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('wms-import-size-secret'), staffDevToken: { token: STAFF_TOKEN, staffId: FIXTURE_OWNER, groupId }, opsToken: OPS_TOKEN, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  await cloud.store.groups.open(groupId, Instant.parse('2026-12-08T08:00:00.000Z'));
});
afterEach(async () => {
  await cloud.close();
});

const BRANDS = ['Lee Kum Kee', 'Haidilao', 'Ayam Brand', 'Adabi', 'Mushroom Garden', 'Chop Cheong Bee', 'Golden Chef', ''];
const PRODUCTS = [
  { name: 'Premium Oyster Sauce Restaurant Pack', baseUnit: 'gram', category: 'Soup base', size: '5.1kg', packs: 'carton = 20400; tin = 5100', prefix: 'SAU' },
  { name: 'Beef Slices Shabu-Shabu Grade A', baseUnit: 'gram', category: 'Self-serve counter', size: '1kg', packs: 'carton = 10000', prefix: 'FZM' },
  { name: 'Soya Bean Drink Canned', baseUnit: 'piece', category: 'Drinks and add-ons', size: '250ml x 24', packs: 'carton = 24; pallet = 1920', prefix: 'BEV' },
  { name: 'Disposable Chopsticks Bamboo', baseUnit: 'piece', category: 'Other', size: '100 pairs', packs: null, prefix: 'PKG' },
] as const;
const SUPPLIER_NAMES = ['Syarikat Perniagaan Ah Seng Frozen Food Sdn Bhd', 'Hock Lee Food Industries (M) Sdn Bhd', 'Kilang Seng Huat Seafood Trading', 'Golden Harvest Vegetables Supply Sdn. Bhd.'];
const PLACES = ['(Kepong)', '(Klang)', '(Puchong)', '(Shah Alam)', '(Johor Bahru)', ''];
const number = (n: number, width: number) => String(n).padStart(width, '0');

const itemRow = (n: number) => {
  const product = PRODUCTS[n % PRODUCTS.length] ?? PRODUCTS[0];
  const brand = BRANDS[n % BRANDS.length] ?? '';
  return {
    code: `KM-${product.prefix}-${number(n, 4)}`,
    name: [brand, product.name, product.size, `#${String(n)}`].filter(Boolean).join(' '),
    baseUnit: product.baseUnit,
    category: product.category,
    packSizes: product.packs,
    lotTracked: n % 5 === 0 ? 'yes' : 'no',
    sourceId: `${product.prefix}-${brand.slice(0, 3).toUpperCase() || 'GEN'}-${product.size.replace(/\s+/g, '').toUpperCase()}-${number(n, 5)}`,
  };
};
const supplierRow = (n: number) => ({
  code: `SUP${number(n, 5)}`,
  name: [SUPPLIER_NAMES[n % SUPPLIER_NAMES.length], PLACES[n % PLACES.length], `#${String(n)}`].filter(Boolean).join(' '),
  sourceId: `400-${String.fromCharCode(65 + (n % 26))}${number(n, 5)}`,
});
const lines = <T>(count: number, row: (n: number) => T) => Array.from({ length: count }, (_, at) => row(at + 1));

const fullFile = JSON.stringify({ sourceSystem: 'autocount', items: lines(MOST_IMPORT_ROWS, itemRow), suppliers: lines(MOST_IMPORT_ROWS, supplierRow) });

type Answer = { readonly status: number; readonly body: { readonly ok?: boolean; readonly result?: { readonly outcome?: string; readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[]; readonly issues?: readonly { readonly message: string }[] } } };
async function importAsOps(file: string): Promise<Answer> {
  const response = await cloud.app.request(IMPORT, { method: 'POST', body: file, headers: { 'content-type': 'application/json', authorization: `Ops ${OPS_TOKEN}` } });
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) as Answer['body'] };
  } catch {
    return { status: response.status, body: { result: { outcome: text } } };
  }
}
const kindsOf = (answer: Answer) => {
  const counts: Record<string, number> = {};
  for (const { kind } of answer.body.result?.events ?? []) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
};
async function shown(projection: string, query: string): Promise<readonly Record<string, unknown>[]> {
  const response = await cloud.app.request(`/api/g/${groupId}/wms/show/${projection}?${query}`, { headers: { authorization: `Bearer ${STAFF_TOKEN}` } });
  const body = (await response.json()) as { readonly result?: { readonly rows?: readonly Record<string, unknown>[] } };
  return body.result?.rows ?? [];
}

describe("a group's whole stock list in one import file", () => {
  it('lands 5,000 items and 5,000 suppliers sent as one file of about 1.4 MB, and the same file again adds nothing', async () => {
    const bytes = Buffer.byteLength(fullFile);
    expect(bytes).toBeGreaterThan(1.3 * MiB);
    expect(bytes).toBeLessThan(2 * MiB);

    const first = await importAsOps(fullFile);
    expect({ status: first.status, outcome: first.body.result?.outcome, kinds: kindsOf(first) }).toEqual({ status: 200, outcome: 'accepted', kinds: { 'stock item added': MOST_IMPORT_ROWS, 'supplier added': MOST_IMPORT_ROWS, 'stock lists imported': 1 } });

    const events = first.body.result?.events ?? [];
    const lastItem = events.filter((event) => event.kind === 'stock item added').at(-1)?.payload;
    const lastSupplier = events.filter((event) => event.kind === 'supplier added').at(-1)?.payload;
    expect(await shown('stock-items', `stockItemId=${String(lastItem?.['stockItemId'])}`)).toMatchObject([{ code: itemRow(MOST_IMPORT_ROWS).code, name: itemRow(MOST_IMPORT_ROWS).name, endedAt: null }]);
    expect(await shown('suppliers', `supplierId=${String(lastSupplier?.['supplierId'])}`)).toMatchObject([{ code: supplierRow(MOST_IMPORT_ROWS).code, name: supplierRow(MOST_IMPORT_ROWS).name, endedAt: null }]);

    const again = await importAsOps(fullFile);
    expect({ status: again.status, outcome: again.body.result?.outcome, kinds: kindsOf(again) }).toEqual({ status: 200, outcome: 'accepted', kinds: { 'stock lists imported': 1 } });
  });

  it('the owner reads every item and supplier of the file, 500 a page, as the Stock items and Suppliers pages read them', async () => {
    expect((await importAsOps(fullFile)).status).toBe(200);
    for (const [projection, idField, codeOf] of [['stock-items', 'stockItemId', (n: number) => itemRow(n).code], ['suppliers', 'supplierId', (n: number) => supplierRow(n).code]] as const) {
      const pages: number[] = [];
      const codes = new Set<unknown>();
      let after: string | undefined;
      for (;;) {
        const page = await shown(projection, after === undefined ? 'limit=500' : `limit=500&after=${after}`);
        pages.push(page.length);
        for (const row of page) codes.add(row['code']);
        const last = page.at(-1)?.[idField];
        after = typeof last === 'string' ? last : undefined;
        if (page.length < 500) break;
      }
      expect({ projection, pages: pages.length, firstPage: pages[0], rows: codes.size }).toEqual({ projection, pages: 11, firstPage: 500, rows: MOST_IMPORT_ROWS });
      expect(codes.has(codeOf(1)) && codes.has(codeOf(MOST_IMPORT_ROWS))).toBe(true);
    }
  });

  it('turns away a file one byte past 2 MiB in words that say to split it', async () => {
    expect(declaredBytes()).toBe(2 * MiB);
    const tooBig = fullFile + ' '.repeat(2 * MiB + 1 - Buffer.byteLength(fullFile));
    const answer = await importAsOps(tooBig);
    expect({ status: answer.status, outcome: answer.body.result?.outcome, issues: answer.body.result?.issues?.map((issue) => issue.message) }).toEqual({
      status: 413,
      outcome: 'invalid',
      issues: ["this file is larger than 2 MB (2097152 bytes), the most one 'import stock lists' takes in one go: split it into smaller files"],
    });
  });
});
