import type { Config } from 'prettier';

/**
 * Extensions oxfmt supports — its territory, gated in `overrides` below. Hand-mirrored from oxfmt's language support:
 * it exports no machine-readable list (only `defineConfig`, `format` and `jsTextToDoc`), so re-sync this when upgrading
 * oxfmt. A missed overlap shows up as a red `lint:format` (both tools check the same state), never as silent
 * ping-ponging.
 */
const OXFMT_FILE_EXTENSIONS = [
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'vue',
  'svelte',
  'html',
  'mjml',
  'hbs',
  'handlebars',
  'graphql',
  'gql',
  'json',
  'jsonc',
  'json5',
  'css',
  'scss',
  'less',
  'yml',
  'yaml',
  'md',
] as const;

/**
 * Shared territory, re-allowed for Prettier: oxfmt formats Markdown structure and its js/json fences but leaves sh/bash
 * fences verbatim — Prettier formats those.
 */
const SUPPORTED_OVERLAP_FILE_EXTENSIONS: (typeof OXFMT_FILE_EXTENSIONS)[number][] = [
  //
  'md',
];

/**
 * Prettier formats everything it has a parser for (core + plugins), EXCEPT oxfmt's territory (`oxfmtExtensions`), gated
 * in `overrides` via `requirePragma` — shared territory is whitelisted back through
 * `SUPPORTED_OVERLAP_FILE_EXTENSIONS`. Style options mirror oxfmt.config.ts so both tools agree wherever they overlap;
 * if an upgrade ever makes them disagree, `lint:format` turns red instead of silently ping-ponging.
 */
export default {
  trailingComma: 'es5',
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: true,
  arrowParens: 'always',
  printWidth: 120,
  endOfLine: 'lf',
  // Markdown: one line per paragraph, as in oxfmt. It also decides tables wider than `printWidth`: both tools print
  // them compact under `never` and aligned otherwise, so a mismatch here turns every wide table red in `lint:format`.
  proseWrap: 'never',

  xmlWhitespaceSensitivity: 'preserve',

  iniSpaceAroundEquals: true,

  plugins: ['prettier-plugin-sh', 'prettier-plugin-ini', '@prettier/plugin-xml'],

  overrides: [
    // Oxfmt's territory: these files are only formatted if they start with a `/** @prettier */` pragma comment,
    // which none do. Encoding the split here — not in scripts, globs or ignore files — keeps every entry point
    // consistent: `prettier --check .`, editor format-on-save, lint-staged and the format scripts. Prettier-only
    // exclusions must ALSO live here (as `requirePragma: true` overrides), never in .prettierignore: oxfmt auto-reads
    // that file, so it holds only SHARED ignores (see its header).

    {
      files: OXFMT_FILE_EXTENSIONS.map((ext) => `**/*.${ext}`),
      options: {
        // Already covered by Oxfmt
        requirePragma: true,
      },
    },

    {
      files: SUPPORTED_OVERLAP_FILE_EXTENSIONS.map((ext) => `**/*.${ext}`),
      options: {
        // Re-enabled to be formatted by Oxfmt and Prettier
        requirePragma: false,
      },
    },

    {
      // The examples of the documentation site and of the READMEs are laid out by hand: see the same override in
      // oxfmt.config.ts.
      files: ['apps/docs/src/**/*.md', 'README.md', 'packages/*/README.md'],
      options: {
        embeddedLanguageFormatting: 'off',
      },
    },

    {
      files: ['.npmrc'],
      options: {
        parser: 'ini',
        iniSpaceAroundEquals: false,
      },
    },
  ],
} satisfies Config;
