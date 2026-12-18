import { describe, expect, it } from 'vitest';
import { compositions } from './gen.ts';

/**
 * A shell's composed list (packages/domain/src/features.gen.ts and the rest)
 * once inferred its type from every manifest it holds: with kitchen-display,
 * the tender and the receipt in bill-and-receipt, `tsc -b` refused the
 * domain's declaration with TS7056 (the inferred type is longer than the
 * compiler will write out; fm/receipt-effect, 20 Nov 2026). The generated
 * file is the contract here: a typed list names each unit by reference, so
 * its declaration stays one `typeof` per unit however large a manifest grows.
 */
describe('compositions', () => {
  const files = ['features/rota/domain/index.ts', 'features/gift-card/domain/index.ts', 'features/rota/FEATURE.md'];
  const domain = compositions(files).find((generated) => generated.path === 'packages/domain/src/features.gen.ts');

  it('types a composed list by reference to each unit, in folder order, and keeps its literal tuple', () => {
    expect(domain?.content).toContain("import { feature as giftCard } from '../../../features/gift-card/domain/index.ts';");
    expect(domain?.content).toContain('export const manifests: readonly [typeof giftCard, typeof rota] = [giftCard, rota] as const satisfies readonly AnyFeature[];');
  });

  it('an empty tree composes an empty typed list', () => {
    const empty = compositions([]).find((generated) => generated.path === 'packages/domain/src/features.gen.ts');
    expect(empty?.content).toContain('export const manifests: readonly [] = [] as const satisfies readonly AnyFeature[];');
  });
});
