import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { holdFullRun } from './tools/gate/src/lock.ts';

/**
 * One glob over every code root, so a moved or new test file cannot fall
 * outside the run (the store contract once did); the station's tests are
 * carved out of it into their own project, which alone aliases react-native. tools/boundaries/src/repo.test.ts
 * asserts every *.test.ts and *.test.tsx in the repository is run by exactly one project.
 *
 * Workers: a quarter of the cores, not vitest's default of all but one. A
 * suite that boots PGlite per test (WebAssembly Postgres plus migrations) and
 * hashes with production-cost scrypt (128 MiB each) uses more than one core,
 * so 14 such workers on 15 cores oversubscribe the machine on their own: a
 * cold boot that takes 0.6 s alone took 3.5 s in a full idle run, and with
 * other work on the machine tests passed their timeouts. At a quarter the
 * idle run is as fast (about 20 s either way) and the slowest test is half as
 * slow. The timeouts stay vitest's defaults so a hang still goes red fast;
 * suites that boot PGlite per test raise theirs in the file, saying why.
 *
 * Station code (packages/station, each feature's station surface and each seam's device adapters: R26)
 * renders its kit in its tests (@makan/station/testing, under happy-dom) as
 * Metro bundles it for a laptop browser: react-native is react-native-web, a
 * `.web` file wins, and __DEV__ is set. react-native-svg's web build needs
 * Metro's asset registry, so its icons draw nothing there. Those aliases stay
 * in the station project, so no other package's test resolves react-native.
 */
const TESTS = '{packages,features,seams,tools}/**/*.test.{ts,tsx}';

// Off CI, a full run queues for the machine (tools/gate/src/lock.ts holdFullRun).
holdFullRun('vitest');
const STATION = ['packages/station/**/*.test.{ts,tsx}', 'features/*/station/**/*.test.{ts,tsx}', 'seams/*/device/**/*.test.{ts,tsx}'];

export default defineConfig({
  test: {
    // A quarter of the cores, so a developer's machine and the Mac's runner stay responsive; the gate sets MAKAN_WORKERS on a rented CI runner (tools/gate/src/runner.ts).
    maxWorkers: Number(process.env['MAKAN_WORKERS'] ?? Math.max(2, Math.floor(availableParallelism() / 4))),
    // Node 24's V8 can abort freeing dead WebAssembly code (`Check failed: jit_page_->allocations_.erase(addr) == 1`, SIGTRAP; nodejs/node#66366, fixed in V8 upstream, not yet in 24.x). PGlite is WebAssembly, and a CI worker running recipe-lanes.test.ts died of it. Keeping that code avoids the free.
    execArgv: ['--no-wasm-code-gc'],
    projects: [
      { extends: true, test: { name: 'repo', include: [TESTS], exclude: ['**/node_modules/**', ...STATION] } },
      {
        extends: true,
        resolve: {
          alias: [
            { find: /^react-native$/, replacement: 'react-native-web' },
            // Their ES and web builds, so vite (not Node) loads them and their own react-native import takes the alias above.
            { find: /^react-native-safe-area-context$/, replacement: fileURLToPath(new URL('packages/station/node_modules/react-native-safe-area-context/lib/module/index.js', import.meta.url)) },
            { find: /^expo-status-bar$/, replacement: fileURLToPath(new URL('packages/station/node_modules/expo-status-bar/build/StatusBar.web.js', import.meta.url)) },
            { find: /^react-native-svg$/, replacement: fileURLToPath(new URL('packages/station/src/kit/tests/svg.tsx', import.meta.url)) },
          ],
          extensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.mjs', '.js', '.json'],
        },
        define: { __DEV__: 'false' },
        test: { name: 'station', include: STATION, environment: 'happy-dom' },
      },
    ],
  },
});
