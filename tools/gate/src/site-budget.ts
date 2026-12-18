import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { constants, brotliCompressSync } from 'node:zlib';

/**
 * The ordering site's budgets (`pnpm run site-budget`, a gate step), measured
 * on the production build of the command center: its two entries, the staff
 * app (index.html) and the customer ordering site (site.html), built by
 * `vite build` into packages/command-center/dist, with bundle-stats.json
 * beside it (vite.config.ts `bundleStats`: what each chunk holds).
 *
 * Budget 1, the first load: what site.html loads before the page can be
 * used, which is the HTML, its entry chunk and every chunk it imports
 * statically, their CSS and the fonts and pictures those pull in, each
 * counted brotli-compressed (what the cloud sends: statics.ts). Each part
 * has its budget, and the parts together leave room for the menu data the
 * page reads at run time (35 KB of the 320 KB), which no build can measure.
 * The first load may hold none of the staff app's weight (DENIED).
 *
 * Budget 2, the 3D cabinet tier: chunks the site loads only later, by
 * `import()`, that hold three.js or the site kit's 3D code
 * (packages/command-center/src/kit/site/3d/): their code, and with their
 * models and textures the whole tier; every texture is KTX2. None exists yet
 * (U7b builds the tier), so this part of the check holds no chunk today.
 *
 * KB here is 1,000 bytes.
 */

const KB = 1000;

/** Budget 1 (design section 6), in brotli bytes. The data budget is the room left for the menu and kitchen-load reads. */
export const FIRST_LOAD = {
  /** The HTML and the site's CSS. */
  htmlAndCss: 12 * KB,
  /** React, react-dom, the site kit, the first page. */
  js: 120 * KB,
  fonts: 50 * KB,
  /** The first view's pictures: the 2D cabinet frame, a tray tile, the logo. */
  art: 110 * KB,
  /** The menu and kitchen-load reads, at run time: not built, so kept out of the build's total. */
  data: 35 * KB,
  total: 320 * KB,
} as const;

/** Budget 2 (design section 6), in brotli bytes. */
export const THREE_D = {
  /** three.js and the scene code. */
  js: 200 * KB,
  /** The code, the models and their textures together. */
  total: 1500 * KB,
} as const;

/**
 * What the site's first load may never hold, each with why: the staff app's
 * heavy modules (the staff entry is 186 KB brotli of JS: design section 1.6),
 * the staff kit's own barrel, frame and stylesheet, and the 3D tier, which
 * loads only after the page is interactive.
 */
export const DENIED: readonly { readonly module: RegExp; readonly why: string }[] = [
  { module: /\/node_modules\/fflate\//, why: 'fflate (the staff app writes zip files)' },
  { module: /\/node_modules\/uqr\//, why: 'uqr (the staff app draws QR codes)' },
  { module: /\/node_modules\/jsqr\//, why: 'jsqr (the staff app reads QR codes)' },
  { module: /\/node_modules\/@radix-ui\/react-(?:select|menu|dropdown-menu)\//, why: 'radix Select or Menu (the staff kit)' },
  { module: /\/node_modules\/three\//, why: 'three.js (the 3D tier loads after first paint)' },
  { module: /^packages\/command-center\/src\/kit\/site\/3d\//, why: 'the 3D tier (loads after first paint)' },
  { module: /^packages\/command-center\/src\/kit\/index\.ts$/, why: 'the staff kit barrel (@makan/command-center/kit)' },
  { module: /^packages\/command-center\/src\/kit\/frame\.tsx$/, why: 'the staff frame' },
  { module: /^packages\/command-center\/src\/kit\/kit\.css$/, why: "the staff kit's stylesheet (Tailwind and its faces)" },
  { module: /^packages\/command-center\/src\/features\.gen\.ts$/, why: "the staff app's pages (features.gen.ts)" },
];

/** A chunk of the 3D tier: one that holds three.js or the site kit's 3D code. */
const THREE_D_MODULE = /\/node_modules\/three\/|^packages\/command-center\/src\/kit\/site\/3d\//;
const FONT = /\.(?:woff2?|ttf|otf)$/;
const PICTURE = /\.(?:webp|avif|png|jpe?g|gif|svg)$/;
const TEXTURE = /\.(?:ktx2|webp|avif|png|jpe?g|gif|basis|dds)$/;

/** One chunk as bundle-stats.json holds it. */
export interface ChunkStats {
  readonly file: string;
  /** The entry this chunk starts, relative to the repository (`packages/command-center/site.html`), or null. */
  readonly facade: string | null;
  readonly imports: readonly string[];
  readonly dynamicImports: readonly string[];
  readonly modules: readonly string[];
  readonly css: readonly string[];
  readonly assets: readonly string[];
}

export interface BundleStats {
  readonly chunks: readonly ChunkStats[];
}

export const SITE_ENTRY = 'packages/command-center/site.html';

export interface Part {
  readonly name: string;
  readonly bytes: number;
  readonly budget: number;
  readonly files: readonly string[];
}

export interface Judgement {
  readonly parts: readonly Part[];
  /** Every breach, in words: a part past its budget, a denied module in the first load, a texture that is not KTX2. */
  readonly breaches: readonly string[];
}

/**
 * The site's budgets judged on a build: `stats` (bundle-stats.json) and
 * `sizeOf`, a built file's brotli size by its path in dist/.
 */
export function judge(stats: BundleStats, sizeOf: (file: string) => number): Judgement {
  const byFile = new Map(stats.chunks.map((chunk) => [chunk.file, chunk]));
  const entry = stats.chunks.find((chunk) => chunk.facade === SITE_ENTRY);
  if (entry === undefined) return { parts: [], breaches: [`the build has no ${SITE_ENTRY} entry`] };

  const reach = (from: readonly string[], follow: (chunk: ChunkStats) => readonly string[]): ChunkStats[] => {
    const seen = new Map<string, ChunkStats>();
    const queue = [...from];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const chunk = byFile.get(file);
      if (chunk === undefined || seen.has(file)) continue;
      seen.set(file, chunk);
      queue.push(...follow(chunk));
    }
    return [...seen.values()];
  };
  const first = reach([entry.file], (chunk) => chunk.imports);
  const firstFiles = new Set(first.map((chunk) => chunk.file));
  const later = reach(
    first.flatMap((chunk) => chunk.dynamicImports),
    (chunk) => [...chunk.imports, ...chunk.dynamicImports],
  ).filter((chunk) => !firstFiles.has(chunk.file));

  const unique = (files: readonly string[]) => [...new Set(files)];
  const css = unique(first.flatMap((chunk) => chunk.css));
  const assets = unique(first.flatMap((chunk) => chunk.assets));
  const part = (name: string, budget: number, files: readonly string[]): Part => ({ name, budget, files, bytes: files.reduce((sum, file) => sum + sizeOf(file), 0) });
  const firstParts = [
    part('HTML and CSS', FIRST_LOAD.htmlAndCss, ['site.html', ...css]),
    part('JS', FIRST_LOAD.js, first.map((chunk) => chunk.file)),
    part('fonts', FIRST_LOAD.fonts, assets.filter((file) => FONT.test(file))),
    part('art', FIRST_LOAD.art, assets.filter((file) => PICTURE.test(file))),
  ];
  const others = assets.filter((file) => !FONT.test(file) && !PICTURE.test(file));
  const built = FIRST_LOAD.total - FIRST_LOAD.data;
  const firstTotal = part('first load (all but the run-time data)', built, [...firstParts.flatMap((one) => one.files), ...others]);

  const scene = later.filter((chunk) => chunk.modules.some((module) => THREE_D_MODULE.test(module)));
  const sceneAssets = unique(scene.flatMap((chunk) => [...chunk.css, ...chunk.assets]));
  const sceneJs = part('3D code', THREE_D.js, scene.map((chunk) => chunk.file));
  const sceneTotal = part('3D total', THREE_D.total, [...sceneJs.files, ...sceneAssets]);

  const parts = [...firstParts, firstTotal, sceneJs, sceneTotal];
  const breaches = [
    ...parts.filter((one) => one.bytes > one.budget).map((one) => `${one.name}: ${kb(one.bytes)} is over its budget of ${kb(one.budget)} brotli`),
    ...first.flatMap((chunk) =>
      chunk.modules.flatMap((module) => {
        const denied = DENIED.find(({ module: pattern }) => pattern.test(module));
        return denied === undefined ? [] : [`first load: ${chunk.file} holds ${module}, ${denied.why}`];
      }),
    ),
    ...sceneAssets.filter((file) => TEXTURE.test(file) && !file.endsWith('.ktx2')).map((file) => `3D: ${file} is a texture that is not KTX2`),
  ];
  return { parts, breaches };
}

const kb = (bytes: number) => `${(bytes / KB).toFixed(1)} KB`;

/** A built file's size as the cloud sends it: brotli at its best level, as the build's own copy (vite.config.ts `precompress`). */
export function brotliSize(content: Buffer): number {
  return brotliCompressSync(content, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY } }).length;
}

function main(): void {
  const app = join(import.meta.dirname, '..', '..', '..', 'packages', 'command-center');
  const dist = join(app, 'dist');
  const statsFile = join(app, 'bundle-stats.json');
  if (!existsSync(statsFile)) {
    console.error(`site-budget: no ${statsFile}; build the command center first (pnpm --filter @makan/command-center build)`);
    process.exit(2);
  }
  const stats = JSON.parse(readFileSync(statsFile, 'utf8')) as BundleStats;
  const { parts, breaches } = judge(stats, (file) => brotliSize(readFileSync(join(dist, file))));
  console.log('site-budget: the ordering site (site.html) on the production build, brotli');
  for (const one of parts) console.log(`  ${one.name.padEnd(40)} ${kb(one.bytes).padStart(10)}  of ${kb(one.budget).padStart(10)}  (${String(one.files.length)} files)`);
  if (breaches.length === 0) {
    console.log('site-budget: within every budget');
    return;
  }
  for (const breach of breaches) console.error(`site-budget: ${breach}`);
  process.exit(1);
}

if (import.meta.main) main();
