import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { onAnyHost, type RouteDecl, type RouteEntry } from '@makan/contracts/client';
import { routeTables } from './e2e/routes.gen.ts';

/** The build's version, for a bug report (kit/version.ts): APP_VERSION when the deploy sets it, else the commit, else `dev`. */
function version(): string {
  if (process.env['APP_VERSION'] !== undefined && process.env['APP_VERSION'] !== '') return process.env['APP_VERSION'];
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'dev';
  }
}

/** The text files worth a compressed copy: fonts and images are compressed already. */
const COMPRESSIBLE = /\.(?:js|css|html|svg|json|txt)$/;

/**
 * After the build, a `.br` and a `.gz` copy beside every text file in dist/
 * over 1 KB, which the cloud hands to a browser that accepts one
 * (cloud/src/http/statics.ts): brotli at its best level, since it runs once.
 */
function precompress(): Plugin {
  let outDir = 'dist';
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
  return {
    name: 'makan-precompress',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      for (const file of walk(outDir).filter((path) => COMPRESSIBLE.test(path))) {
        const content = readFileSync(file);
        if (content.length < 1024) continue;
        writeFileSync(`${file}.br`, brotliCompressSync(content, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY } }));
        writeFileSync(`${file}.gz`, gzipSync(content, { level: 9 }));
      }
    },
  };
}

/**
 * The build's source maps (`build.sourcemap: 'hidden'`: no file names its
 * map), moved out of dist/ into sourcemaps/ beside it, one `<file>.js.map`
 * per bundle file. The cloud serves dist/ to every browser; it reads
 * sourcemaps/ only to map a page error's stack to our files
 * (cloud/src/http/client-errors.ts), and the Dockerfile ships it inside the
 * server image.
 */
function mapsBesideDist(): Plugin {
  let outDir = 'dist';
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
  return {
    name: 'makan-maps-beside-dist',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const maps = join(dirname(outDir), 'sourcemaps');
      rmSync(maps, { recursive: true, force: true });
      mkdirSync(maps, { recursive: true });
      for (const file of walk(outDir).filter((path) => path.endsWith('.map'))) renameSync(file, join(maps, basename(file)));
    },
  };
}

const entryRoutes = (entry: RouteEntry): readonly RouteDecl[] => routeTables.flatMap((table) => Object.values(table as Readonly<Record<string, RouteDecl>>).filter((route) => route.entry === entry));

function otherEntry(entry: RouteEntry): Plugin {
  const routes = entryRoutes(entry);
  const ofEntry = onAnyHost(routes);
  return {
    name: `makan-${entry}-entry`,
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: `${entry}-routes.json`, source: `${JSON.stringify(routes.map(({ path, access }) => ({ path, access })), null, 2)}\n` });
    },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const path = (req.url ?? '/').split('?')[0] ?? '/';
        if (ofEntry(path)) req.url = `/${entry}.html${(req.url ?? '').slice(path.length)}`;
        next();
      });
    },
  };
}

/**
 * What each chunk of the build holds, beside dist/ in bundle-stats.json (never
 * served): its file, the entry it starts (`facade`), the chunks it imports
 * and loads later, the source modules in it (relative to the repository) and
 * its CSS and assets. The site's budget reads it with the built files
 * (tools/gate/src/site-budget.ts): what site.html loads first, and what each
 * later chunk pulls in.
 */
function bundleStats(): Plugin {
  let outDir = 'dist';
  const repo = resolve(import.meta.dirname, '../..');
  // A plugin's virtual module starts with \0 and may carry the absolute path anywhere in it.
  const relative = (id: string) => id.replace(/^\0/, '').replaceAll(`${repo}/`, '');
  return {
    name: 'makan-bundle-stats',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    writeBundle(_options, bundle) {
      const chunks = Object.values(bundle).flatMap((file) =>
        file.type === 'chunk'
          ? [
              {
                file: file.fileName,
                facade: file.isEntry && file.facadeModuleId !== null ? relative(file.facadeModuleId) : null,
                imports: file.imports,
                dynamicImports: file.dynamicImports,
                modules: file.moduleIds.map(relative),
                css: [...(file.viteMetadata?.importedCss ?? [])],
                assets: [...(file.viteMetadata?.importedAssets ?? [])],
              },
            ]
          : [],
      );
      mkdirSync(dirname(outDir), { recursive: true });
      writeFileSync(join(dirname(outDir), 'bundle-stats.json'), `${JSON.stringify({ chunks }, null, 2)}\n`);
    },
  };
}

/**
 * `pnpm --filter @makan/command-center build` writes dist/, which the cloud
 * serves (cloud/src/http/statics.ts). `pnpm --filter @makan/command-center dev`
 * runs Vite on :5173 with the API proxied to a local `pnpm cloud` on :8080.
 * Three entries: the staff app, the customer ordering site and the stock
 * station app; shared code (react) is one chunk they load.
 */
export default defineConfig({
  plugins: [react(), tailwindcss(), otherEntry('site'), otherEntry('stock-station'), bundleStats(), mapsBesideDist(), precompress()],
  define: { __MAKAN_VERSION__: JSON.stringify(version()) },
  // Feature pages (features/<f>/ui) resolve react from features/node_modules; pnpm gives it the
  // same real path as this package's, and dedupe keeps one copy if that ever changes.
  resolve: { dedupe: ['react', 'react-dom'] },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: 'hidden',
    rollupOptions: { input: { index: resolve(import.meta.dirname, 'index.html'), site: resolve(import.meta.dirname, 'site.html'), 'stock-station': resolve(import.meta.dirname, 'stock-station.html') } },
  },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8080', '/__emulator': 'http://localhost:8080' },
  },
});
