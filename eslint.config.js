import tseslint from 'typescript-eslint';
import boundaries from './tools/boundaries/eslint.boundaries.js';

/**
 * The root ESLint config: what to lint and how to type-check it, then the
 * boundary rules from tools/boundaries. Type-aware rules use TypeScript's
 * project service: each file is checked by the project `tsc -b` builds it
 * in, found through the root solution's references, with one shared program
 * instead of one per tsconfig (a features or seams file is a member of its
 * shell's project, tools/features/layout.json). One program per tsconfig ran
 * past a 2 GB heap on the CI runner.
 */
export default tseslint.config(
  { ignores: ['docs/**', '**/node_modules/**', '**/dist/**', '**/.tsbuild/**', 'tools/boundaries/probes/**'] },
  ...boundaries,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // Config files are plain JavaScript outside every tsconfig project.
    files: ['**/*.js', '**/*.cjs', '**/*.mjs', 'vitest.config.ts'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: { parserOptions: { project: null, projectService: false, tsconfigRootDir: import.meta.dirname } },
  },
  // CommonJS loads with require(): an Expo config plugin (packages/hardware-android/app.plugin.cjs) has no other way.
  { files: ['**/*.cjs'], languageOptions: { sourceType: 'commonjs' }, rules: { '@typescript-eslint/no-require-imports': 'off' } },
);
