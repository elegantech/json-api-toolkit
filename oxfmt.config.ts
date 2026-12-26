import { defineConfig } from 'oxfmt';

/**
 * Oxfmt is the primary formatter (JS/TS/JSON/CSS/MD/YAML, including js/json code blocks inside Markdown). Prettier
 * covers only what oxfmt can't (see prettier.config.ts). Import sorting is its job too: oxlint has no equivalent of
 * `import/order`.
 *
 * NOTE: editor format-on-save does NOT work for THIS file — oxfmt's stdin/editor pathway skips its own config file
 * (direct CLI formatting works: `nub run fix:format`, lint-staged and `oxfmt oxfmt.config.ts` all handle it).
 */
export default defineConfig({
  // Ignore sources, read by default: .gitignore (root + nested) and .prettierignore (SHARED
  // formatter ignores — Prettier reads it too). Oxfmt-only exclusions would go here in
  // `ignorePatterns`; Prettier-only ones live in prettier.config.ts as requirePragma overrides.
  // `.local/` is in `.gitignore`, which keeps it out of a run over the whole repo, but oxfmt still formats a path it is
  // handed explicitly (an editor's format-on-save), so material copied there would be rewritten.
  ignorePatterns: ['.local/**'],
  singleQuote: true,
  printWidth: 120,
  trailingComma: 'es5',
  // Markdown: no hard wrap — one line per paragraph/bullet, rely on the editor's soft-wrap.
  proseWrap: 'never',
  overrides: [
    {
      // The examples of the documentation site and of the READMEs are laid out by hand, to the width a reader sees:
      // an import on several lines, an object one member per line. A formatter would join them again whenever they
      // fit its own width. Mirrored in prettier.config.ts, which formats the same files.
      files: ['apps/docs/src/**/*.md', 'README.md', 'packages/*/README.md'],
      options: { embeddedLanguageFormatting: 'off' },
    },
    {
      // The examples of `examples/`, which the documentation site embeds. They wrap at the width its column shows,
      // so that the formatter lays them out as the hand-written ones are.
      files: ['examples/**'],
      options: { printWidth: 72 },
    },
  ],
  sortImports: {
    groups: [
      'type-import',
      ['value-builtin', 'value-external'],
      'type-internal',
      'value-internal',
      ['type-parent', 'type-sibling', 'type-index'],
      ['value-parent', 'value-sibling', 'value-index'],
      'unknown',
    ],
    internalPattern: ['@elegantech/', '@/', '~/', '#'],
  },
  jsdoc: {
    addDefaultToDescription: false,
    lineWrappingStyle: 'greedy',
    commentLineStrategy: 'multiline',
    descriptionWithDot: true,
    preferCodeFences: true,
    separateTagGroups: true,
  },
});
