import { builtinRules } from 'eslint/use-at-your-own-risk';
import tseslint from 'typescript-eslint';
import { eslintBlocks, fixLine } from './rules.ts';

/**
 * Core rules under this config's own name, for a row that needs a rule a
 * zone already sets for another row, or that an eslint-disable for that row
 * must not reach: E09 is `boundaries/no-restricted-syntax` beside E07's
 * `no-restricted-syntax` (rules.ts PAGES_USE_MARKET), and E13
 * `boundaries/typed-reads` beside both (PAGES_READ_TYPED), and E14
 * `boundaries/one-environment-list` in every zone (ENVIRONMENTS_ONCE).
 */
const aliased = builtinRules.get('no-restricted-syntax');
if (aliased === undefined) throw new Error('eslint has no core no-restricted-syntax rule');
function forRow(id, rule) {
  if (rule === undefined) throw new Error(`typescript-eslint has no rule for ${id}`);
  const messages = Object.fromEntries(Object.entries(rule.meta.messages).map(([key, text]) => [key, `${id}: ${text} ${fixLine(id)}`]));
  return { ...rule, meta: { ...rule.meta, messages } };
}
const tsRules = tseslint.plugin.rules ?? {};
const plugin = {
  name: 'boundaries',
  rules: {
    'no-restricted-syntax': aliased,
    'typed-reads': aliased,
    'one-environment-list': aliased,
    'exhaustive-switch': forRow('E02', tsRules['switch-exhaustiveness-check']),
    'type-imports': forRow('R08', tsRules['consistent-type-imports']),
  },
};

/**
 * ESLint owns what an import graph cannot see: ambient globals.
 * dependency-cruiser (dependency-cruiser.mjs) owns import paths, and package
 * `exports` maps own deep imports across packages. One block per zone, from
 * the rule table (rules.ts); zones never share a file, so no block can
 * replace another's rule. Imported by the root eslint.config.js. Not named
 * eslint.config.js: ESLint 10 takes the config nearest each file, and this
 * one would then govern tools/boundaries without the root's parser options.
 */
export default tseslint.config({ name: 'boundaries/plugin', plugins: { boundaries: plugin } }, ...tseslint.configs.strictTypeChecked, ...eslintBlocks());
