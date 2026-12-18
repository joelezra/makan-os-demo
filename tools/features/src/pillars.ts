import { posix } from 'node:path';
import ts from 'typescript';
import { pillarWords, pillarsOf, type FeaturePillar, type Pillar, type Registry } from '@makan/contracts';
import type { Finding } from './check.ts';

const NEVER_IMPORTS: Readonly<Record<Pillar, readonly Pillar[]>> = {
  WMS: ['POS', 'KDS', 'CRM'],
  POS: ['WMS'],
  KDS: ['WMS'],
  CRM: ['WMS'],
  none: [],
};

function featureReached(path: string, specifier: string): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const target = posix.normalize(posix.join(posix.dirname(path), specifier));
  return /^features\/([^/]+)\//.exec(target)?.[1];
}

const crossesEditions = (from: FeaturePillar, to: FeaturePillar): string | null => {
  if (typeof to !== 'string') {
    const mine = pillarsOf(from);
    return pillarsOf(to).every((each) => mine.includes(each)) && mine.length > 0 ? null : 'a feature that needs several pillars is imported only by one that needs each of them';
  }
  if (typeof from !== 'string') return to === 'none' || from.includes(to) ? null : 'a feature that needs several pillars imports only features of those pillars or kernel ones';
  return NEVER_IMPORTS[from].includes(to) ? 'WMS and POS, KDS or CRM never import each other, so each edition builds without the other' : null;
};

/**
 * F18, the editions rule: WMS is sold alone as well as with the suite, so a
 * WMS feature imports no POS, KDS or CRM feature, and none of those imports a
 * WMS feature, in any surface, tests included. Each reads the other only
 * through a port with an adapter per edition, or through a kernel feature
 * (pillar `none`) both may read. A feature that needs several pillars (a
 * bridge, running only where all are on) may import features of each of them;
 * no feature that lacks one of them imports it.
 */
export function pillarRule(files: readonly { readonly path: string; readonly text: string }[], registry: Pick<Registry, 'features'>): readonly Finding[] {
  const pillars = new Map<string, FeaturePillar>(registry.features.map((feature) => [feature.name, feature.pillar]));
  return files.flatMap(({ path, text }) => {
    const from = /^features\/([^/]+)\//.exec(path)?.[1];
    const pillar = from === undefined ? undefined : pillars.get(from);
    if (from === undefined || pillar === undefined) return [];
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    return ts.preProcessFile(text, true, true).importedFiles.flatMap((imported): Finding[] => {
      const to = featureReached(path, imported.fileName);
      const theirs = to === undefined || to === from ? undefined : pillars.get(to);
      const why = theirs === undefined ? null : crossesEditions(pillar, theirs);
      if (to === undefined || theirs === undefined || why === null) return [];
      return [
        {
          rule: 'F18',
          file: path,
          line: source.getLineAndCharacterOfPosition(imported.pos).line + 1,
          message: `features/${from} (pillar ${pillarWords(pillar)}) imports features/${to} (pillar ${pillarWords(theirs)}): ${why}`,
          fix: 'move what both need into @makan/contracts or a kernel feature (pillar none), or read the other pillar through a seam port with an adapter for each edition, or a feature that needs both pillars',
        },
      ];
    });
  });
}
