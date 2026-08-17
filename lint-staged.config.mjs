/**
 * Pre-commit (lint-staged). A single `*` glob runs all staged files through every tool, in a deterministic
 * lint-then-format order — no extension lists to keep in sync.
 *
 * Each tool must tolerate a set that includes files it doesn't handle:
 *
 * - Oxlint needs `--no-error-on-unmatched-pattern` (otherwise it exits non-zero when a commit stages only non-JS/TS
 *   files),
 * - ESLint needs `--no-warn-ignored`
 * - Oxfmt skips unsupported formats within a set, but needs `--no-error-on-unmatched-pattern` for the case where the
 *   whole set is unsupported (a commit staging only *.sh, say), and
 * - Prettier needs `--ignore-unknown` (its real scope — *.sh and *.md only — is encoded in prettier.config.ts via
 *   requirePragma).
 *
 * Prettier runs AFTER `oxfmt` in the same glob on purpose: a second glob entry matching the same files would run
 * concurrently in lint-staged and race `oxfmt` writing *.md. The serial order converges: `oxfmt` owns Markdown
 * structure and its js/json code blocks (and leaves sh blocks verbatim); `prettier` then formats only the sh blocks
 * (and *.sh).
 */
export default {
  '*': [
    'oxlint --fix --no-error-on-unmatched-pattern',
    'eslint --fix --no-warn-ignored',
    'oxfmt --no-error-on-unmatched-pattern',
    'prettier --write --ignore-unknown',
  ],
};
