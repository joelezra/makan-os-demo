import { describe, expect, it } from 'vitest';
import { FIRST_LOAD, SITE_ENTRY, THREE_D, judge, type BundleStats, type ChunkStats } from './site-budget.ts';

/** The site's budgets judged on made-up builds; the real build is judged by the gate step itself (`pnpm run site-budget`). */
const chunk = (file: string, held: Partial<ChunkStats> = {}): ChunkStats => ({ file, facade: null, imports: [], dynamicImports: [], modules: [], css: [], assets: [], ...held });
const KB = 1000;

const lean: BundleStats = {
  chunks: [
    chunk('assets/site.js', { facade: SITE_ENTRY, imports: ['assets/shared.js'], dynamicImports: ['assets/page.js'], modules: ['packages/command-center/src/site/main.tsx'], css: ['assets/site.css'] }),
    chunk('assets/shared.js', { modules: ['node_modules/.pnpm/react@19.3.0/node_modules/react/index.js'] }),
    chunk('assets/page.js', { modules: ['features/site-sample/ui/order.tsx'], assets: ['assets/cabinet.webp'] }),
    chunk('assets/index.js', { facade: 'packages/command-center/index.html', imports: ['assets/shared.js'], modules: ['node_modules/.pnpm/fflate@0.8.2/node_modules/fflate/esm/browser.js', 'packages/command-center/src/kit/index.ts'] }),
  ],
};
const sizes: Readonly<Record<string, number>> = { 'site.html': 1 * KB, 'assets/site.css': 2 * KB, 'assets/site.js': 10 * KB, 'assets/shared.js': 60 * KB, 'assets/page.js': 30 * KB, 'assets/index.js': 186 * KB, 'assets/cabinet.webp': 76 * KB };
const sizeOf = (file: string) => sizes[file] ?? 0;
const part = (name: string, stats: BundleStats, size = sizeOf) => judge(stats, size).parts.find((one) => one.name === name);

describe('the site budget', () => {
  it("counts site.html, its entry, the chunks it imports and their CSS as the first load, never a lazy page or the staff app's chunks", () => {
    const { parts, breaches } = judge(lean, sizeOf);
    expect(breaches).toEqual([]);
    expect(part('HTML and CSS', lean)).toMatchObject({ bytes: 3 * KB, files: ['site.html', 'assets/site.css'] });
    expect(part('JS', lean)).toMatchObject({ bytes: 70 * KB, files: ['assets/site.js', 'assets/shared.js'] });
    expect(parts.find((one) => one.name.startsWith('first load'))).toMatchObject({ bytes: 73 * KB, budget: FIRST_LOAD.total - FIRST_LOAD.data });
  });

  it('fails a first load past its budget, naming the part', () => {
    const { breaches } = judge(lean, (file) => (file === 'assets/shared.js' ? 115 * KB : sizeOf(file)));
    expect(breaches).toEqual(['JS: 125.0 KB is over its budget of 120.0 KB brotli']);
  });

  it("fails a first load that pulls in the staff app's modules or the 3D tier, naming the chunk and the module", () => {
    const heavy: BundleStats = { chunks: lean.chunks.map((one) => (one.file === 'assets/shared.js' ? { ...one, modules: [...one.modules, 'node_modules/.pnpm/uqr@0.1.2/node_modules/uqr/dist/index.mjs', 'packages/command-center/src/kit/index.ts', 'packages/command-center/src/kit/site/3d/scene.ts'] } : one)) };
    expect(judge(heavy, sizeOf).breaches).toEqual([
      'first load: assets/shared.js holds node_modules/.pnpm/uqr@0.1.2/node_modules/uqr/dist/index.mjs, uqr (the staff app draws QR codes)',
      'first load: assets/shared.js holds packages/command-center/src/kit/index.ts, the staff kit barrel (@makan/command-center/kit)',
      'first load: assets/shared.js holds packages/command-center/src/kit/site/3d/scene.ts, the 3D tier (loads after first paint)',
    ]);
  });

  it('counts fonts and pictures the first load pulls in against their own budgets', () => {
    const dressed: BundleStats = { chunks: lean.chunks.map((one) => (one.file === 'assets/site.js' ? { ...one, assets: ['assets/face.woff2', 'assets/logo.svg'] } : one)) };
    const size = (file: string) => (file === 'assets/face.woff2' ? 55 * KB : file === 'assets/logo.svg' ? 4 * KB : sizeOf(file));
    expect(part('fonts', dressed, size)).toMatchObject({ bytes: 55 * KB });
    expect(part('art', dressed, size)).toMatchObject({ bytes: 4 * KB });
    expect(judge(dressed, size).breaches).toEqual(['fonts: 55.0 KB is over its budget of 50.0 KB brotli']);
  });

  it('counts a lazy chunk holding three.js or kit/site/3d against the 3D budget, with its models, and fails a texture that is not KTX2', () => {
    const scene = chunk('assets/scene.js', { modules: ['node_modules/.pnpm/three@0.187.0/node_modules/three/build/three.module.js', 'packages/command-center/src/kit/site/3d/scene.ts'], imports: ['assets/scene-fog.js'], assets: ['assets/cabinet-1.glb', 'assets/wood.ktx2', 'assets/tray.png'] });
    const fog = chunk('assets/scene-fog.js', { modules: ['packages/command-center/src/kit/site/3d/fog.ts'] });
    const withScene: BundleStats = { chunks: [...lean.chunks.map((one) => (one.file === 'assets/page.js' ? { ...one, dynamicImports: ['assets/scene.js'] } : one)), scene, fog] };
    const size = (file: string) => ({ 'assets/scene.js': 180 * KB, 'assets/scene-fog.js': 15 * KB, 'assets/cabinet-1.glb': 600 * KB, 'assets/wood.ktx2': 500 * KB, 'assets/tray.png': 300 * KB })[file] ?? sizeOf(file);
    const { breaches } = judge(withScene, size);
    expect(part('3D code', withScene, size)).toMatchObject({ bytes: 195 * KB, budget: THREE_D.js });
    expect(part('3D total', withScene, size)).toMatchObject({ bytes: 1595 * KB, budget: THREE_D.total });
    expect(part('JS', withScene, size)?.bytes).toBe(70 * KB);
    expect(breaches).toEqual(['3D total: 1595.0 KB is over its budget of 1500.0 KB brotli', '3D: assets/tray.png is a texture that is not KTX2']);
  });

  it('fails a build without the site entry', () => {
    expect(judge({ chunks: lean.chunks.filter((one) => one.facade !== SITE_ENTRY) }, sizeOf).breaches).toEqual([`the build has no ${SITE_ENTRY} entry`]);
  });
});
