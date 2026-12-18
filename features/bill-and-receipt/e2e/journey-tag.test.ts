import { existsSync, readFileSync } from 'node:fs';
import { journey } from '@makan/command-center/e2e';
import { describe, expect, it } from 'vitest';

const list = JSON.parse(readFileSync(new URL('../../../tools/features/journeys.gen.json', import.meta.url), 'utf8')) as { approved: readonly { id: string }[] };
const OWN = 'bill-and-receipt.failed-payments-end-order';
const other = list.approved.map((entry) => entry.id).find((id) => !id.startsWith('bill-and-receipt.') && existsSync(new URL(`../../${id.split('.')[0] ?? ''}`, import.meta.url))) ?? '';

describe("journey() in this feature's e2e folder", () => {
  it("reads this file as the caller: tags its own journey and refuses another feature's, as F09 does for recipes", () => {
    expect(journey(OWN).annotation).toEqual([{ type: 'journey', description: OWN }]);
    expect(() => journey(other)).toThrow(`journey('${other}') in features/bill-and-receipt/e2e/journey-tag.test.ts: a journey of another feature`);
  });
});
