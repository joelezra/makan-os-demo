import { cpSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
writeFileSync(join(fn, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 60, memory: 2048 }));
writeFileSync(
  join(output, 'config.json'),
  JSON.stringify({ version: 3, routes: [{ src: '/assets/(.*)', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true }, { handle: 'filesystem' }, { src: '/(.*)', dest: '/index' }] }),
);
