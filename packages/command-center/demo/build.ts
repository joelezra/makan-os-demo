import { cpSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const output = join(here, '.vercel', 'output');
const fn = join(output, 'functions', 'index.func');
const dist = fileURLToPath(new URL('../dist', import.meta.url));

const fromHere = createRequire(join(here, '..', 'package.json'));
const fromVite = createRequire(realpathSync(fromHere.resolve('vite/package.json')));
const { build } = fromVite('esbuild') as typeof import('esbuild');

rmSync(output, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: [join(here, 'handler.ts')],
  outfile: join(fn, 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@electric-sql/pglite', '@electric-sql/pglite/*'],
  banner: { js: "import { createRequire as __demoRequire } from 'node:module'; const require = __demoRequire(import.meta.url);" },
  logLevel: 'warning',
});
const pglite = realpathSync(join(here, '..', '..', 'cloud', 'node_modules', '@electric-sql', 'pglite'));
cpSync(pglite, join(fn, 'node_modules', '@electric-sql', 'pglite'), { recursive: true, dereference: true });
cpSync(dist, join(fn, 'static'), { recursive: true });
const store = join(here, '..', '..', 'cloud', 'src', 'store');
for (const file of readdirSync(store)) if (file.endsWith('.sql')) cpSync(join(store, file), join(fn, file));
cpSync(join(dist, 'assets'), join(output, 'static', 'assets'), { recursive: true });
writeFileSync(join(fn, 'package.json'), JSON.stringify({ type: 'module' }));
// The seeded database, made once here by the bundle itself, so a cold start opens a copy of it instead of seeding again (boot.ts).
const snapshot = spawnSync(
  process.execPath,
  ['--no-wasm-code-gc', '--input-type=module', '-e', `const { snapshotDemoCloud } = await import(${JSON.stringify(pathToFileURL(join(fn, 'index.mjs')).href)}); await snapshotDemoCloud(${JSON.stringify(fn)}); process.exit(0);`],
  { stdio: 'inherit', env: { ...process.env, MAKAN_DEMO_SNAPSHOT: '1' } },
);
if (snapshot.status !== 0) throw new Error(`demo snapshot failed: ${String(snapshot.status ?? snapshot.signal)}`);
// Singapore (sin1), next to the people the demo is shown to in Malaysia: the default region is in the United States, a Pacific crossing on every read.
writeFileSync(join(fn, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 60, memory: 2048, regions: ['sin1'] }));
writeFileSync(
  join(output, 'config.json'),
  JSON.stringify({ version: 3, routes: [{ src: '/assets/(.*)', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true }, { handle: 'filesystem' }, { src: '/(.*)', dest: '/index' }] }),
);
