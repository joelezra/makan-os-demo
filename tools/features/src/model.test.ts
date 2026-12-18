import { describe, expect, it } from 'vitest';
import { importingUnits } from './model.ts';

/**
 * A map's importers line once listed every file outside the feature that
 * imports it, on one line: two pull requests that each added a file to some
 * other feature both rewrote that line of this feature's MAP.gen.md, and
 * merged with a conflict (#206 and #214, 18 Nov 2026). It names each
 * importing unit once instead, a feature or seam folder or a shell's file,
 * so it changes only when a new unit starts importing.
 */
describe('importingUnits', () => {
  it('names each importing feature or seam once by its folder, and any other file by its path', () => {
    expect(importingUnits(['features/talk/ui/members.tsx', 'packages/domain/src/features.gen.ts', 'features/talk/domain/decider.ts', 'seams/scale/port/index.ts', 'features/rota/domain/manifest.ts'])).toEqual([
      'features/rota',
      'features/talk',
      'packages/domain/src/features.gen.ts',
      'seams/scale',
    ]);
  });

  it('is the same when a file is added to a feature that already imports', () => {
    const before = importingUnits(['features/talk/domain/decider.ts', 'packages/domain/src/features.gen.ts']);
    expect(importingUnits(['features/talk/domain/decider.ts', 'features/talk/checks/card-hold.check.ts', 'packages/domain/src/features.gen.ts'])).toEqual(before);
  });
});
