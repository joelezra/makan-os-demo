import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { journey, journeyTag } from './fixture.ts';

const list = JSON.parse(readFileSync(new URL('../../../tools/features/journeys.gen.json', import.meta.url), 'utf8')) as { approved: readonly { id: string }[]; proposed: readonly { id: string }[] };
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const folders = new Set(readdirSync(join(ROOT, 'features'), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() && !entry.name.startsWith('_') ? [entry.name] : [])));
const featureOf = (id: string) => id.split('.')[0] ?? '';

const ids = [...list.approved, ...list.proposed].map((entry) => entry.id);
const mine = ids.find((id) => folders.has(featureOf(id))) ?? '';
const own = featureOf(mine);
const other = ids.find((id) => folders.has(featureOf(id)) && featureOf(id) !== own) ?? '';
const unfoldered = ids.find((id) => !folders.has(featureOf(id))) ?? '';
const SPEC = `features/${own}/e2e/pay.station.spec.ts`;

describe('journey()', () => {
  it('tags a test with an approved journey', () => {
    const id = list.approved[0]?.id ?? '';
    expect(journey(id)).toEqual({ tag: '@journey', annotation: [{ type: 'journey', description: id }] });
  });

  it('tags a test with a proposed journey, as a recipe may prove one (F09)', () => {
    const id = list.proposed[0]?.id ?? '';
    expect(() => journey(id)).not.toThrow();
    expect(journey(id)).toEqual({ tag: '@journey', annotation: [{ type: 'journey', description: id }] });
  });

  it('refuses an id neither list has, a typo, and names the file it read', () => {
    expect(() => journey(list.approved[0]?.id ?? '', 'kds.card-aproved')).toThrow(/journey\('kds\.card-aproved'\): no approved or proposed journey of tools\/features\/journeys\.gen\.json/);
  });

  it("in a feature's e2e folder, tags that feature's journeys and refuses another feature's, as F09 does for recipes", () => {
    expect(journeyTag(`${ROOT}${SPEC}`, [mine]).annotation).toEqual([{ type: 'journey', description: mine }]);
    expect(() => journeyTag(`${ROOT}${SPEC}`, [mine, other])).toThrow(`journey('${other}') in ${SPEC}: a journey of another feature`);
  });

  it('lets a feature tag a journey of a feature with no folder yet, and the shell tag any feature', () => {
    expect(unfoldered).not.toBe('');
    expect(() => journeyTag(`${ROOT}${SPEC}`, [unfoldered])).not.toThrow();
    expect(() => journeyTag(`${ROOT}packages/command-center/e2e/custom-host.spec.ts`, [other, mine])).not.toThrow();
  });

  it('reads the spec file from its caller: this test file, a shell one, may tag any feature', () => {
    expect(() => journey(other, mine)).not.toThrow();
  });
});
