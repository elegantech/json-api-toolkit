// @ts-check

import { fixupPluginRules } from '@eslint/compat';
import stylistic from '@stylistic/eslint-plugin';
import fileExtension from 'eslint-plugin-file-extension-in-import-ts';
import importEsm from 'eslint-plugin-import-esm';
import unusedImports from 'eslint-plugin-unused-imports';
import tseslint from 'typescript-eslint';

/**
 * Minimal ESLint config — ONLY the rules oxlint has no built-in equivalent for. Everything else (correctness, unicorn,
 * typescript, import, type-aware) is oxlint's job; see oxlint.config.ts and CONTRIBUTING.md. The lint pipeline runs
 * `oxlint && eslint`. ESLint goes away entirely once oxlint covers these natively.
 *
 * Not type-aware (no projectService): these four rules are syntactic, so ESLint stays fast.
 */
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/.turbo/**',
      '**/.output/**',
      '**/coverage/**',
      '**/.cache/**',
      '.local/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [tseslint.configs.base],
    plugins: {
      'file-extension-in-import-ts': fixupPluginRules(fileExtension),
      // fixup: still calls context.getPhysicalFilename(), removed in ESLint 10
      'import-esm': fixupPluginRules(importEsm),
      '@stylistic': stylistic,
      'unused-imports': unusedImports,
    },
    rules: {
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'typeParameter', format: ['PascalCase'], prefix: ['T'] },
      ],
      'file-extension-in-import-ts/file-extension-in-import-ts': ['warn', 'always', { extMapping: { '.ts': '.js' } }],
      'import-esm/explicit-extension': 'error',
      'unused-imports/no-unused-imports': 'warn',
      'unused-imports/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
      '@stylistic/padding-line-between-statements': [
        'warn',
        { blankLine: 'always', prev: '*', next: '*' },
        { blankLine: 'any', prev: 'import', next: 'import' },
      ],
      '@stylistic/spaced-comment': ['warn', 'always', { markers: ['/'] }],
    },
  }
);
