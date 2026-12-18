import { depcruiseRules } from './rules.ts';

/**
 * dependency-cruiser: the import-path rules, from the rule table (rules.ts).
 * Three layers enforce the boundaries, each for what the others cannot see:
 *   - package `exports` maps: a deep import into another package does not
 *     resolve at all (packages/domain/package.json);
 *   - this file: import paths inside a package and across the graph;
 *   - eslint.boundaries.js: ambient globals (Date, fetch, crypto) an import graph never shows.
 *
 * Rules match the path an import resolves to, relative to the directory the
 * cruise runs from: the repository, or probes/repo/ in src/probes.test.ts.
 *
 * Run: depcruise --config tools/boundaries/dependency-cruiser.mjs .
 */
/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: depcruiseRules(),
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^(packages|tools)/[^/]+/(dist|\\.tsbuild)/|^tools/boundaries/probes/|(^|/)(playwright-report|test-results)/|^docs/|^\\.[^./]' },
    // Workspace `exports` point at .ts sources; resolve them as Node and the bundlers do.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
      extensions: ['.ts', '.tsx', '.js', '.cjs', '.mjs', '.json'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
