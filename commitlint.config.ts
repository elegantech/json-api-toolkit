import type { SyncRule, UserConfig } from '@commitlint/types';

import { execFileSync } from 'node:child_process';

/**
 * Commit message linting — enforces Conventional Commits with a fixed scope list. See
 * https://www.conventionalcommits.org and CONTRIBUTING.md.
 */

// Scope → required path(s). Checked against the files staged for the commit: when every
// staged file falls under one of a scope's paths, the commit must use that scope. A scope
// may list more than one path (e.g. if a package later moves or gains a second location).
//
// The first scope that claims a file wins, so the order matters: the pages a package has in the documentation site
// are that package's, and only what is left of the site takes `docs`.
const SCOPED_PATHS: Readonly<Record<string, readonly string[]>> = {
  core: ['packages/json-api-core/', 'apps/docs/src/core/'],
  'nestjs-typeorm': ['packages/json-api-nestjs-typeorm/', 'apps/docs/src/nestjs/'],
  testing: ['packages/json-api-testing/', 'apps/docs/src/testing/'],
  tsconfigs: ['packages/@shared/tsconfigs/'],
  docs: ['apps/docs/'],
  readme: ['README.md'],
  contributing: ['CONTRIBUTING.md'],
  examples: ['examples/'],
  // New package → add here as: <short-name>: ['packages/<dir>/'],
  // New app → add here as: <name>: ['apps/<name>/'],
};

// Cross-cutting scopes that don't map to a single directory — never enforced by path.
const EXTRA_SCOPES: readonly string[] = ['agents', 'deps', 'workspace'];

// Tool scopes for repo tooling, each restricted to the commit types that fit the tool's
// purpose (lint/format tools → chore/style; the build orchestrator → build; git hooks, dev
// servers and the release tool → chore). These commits are not part of package releases —
// they exist for a general development changelog. Never enforced by path.
const TOOL_SCOPE_TYPES: Readonly<Record<string, readonly string[]>> = {
  changesets: ['chore'],
  commitlint: ['chore', 'style'],
  husky: ['chore'],
  'lint-staged': ['chore', 'style'],
  oxfmt: ['chore', 'style'],
  oxlint: ['chore', 'style'],
  portless: ['chore'],
  prettier: ['chore', 'style'],
  turbo: ['build'],
};

// Scopes the type `docs` is not for. That type documents a package, under the scope of the package; the site as a
// structure, the README of the repository and the contributing guide change nothing a package says, so they are a
// `chore`.
const SCOPE_FORBIDDEN_TYPES: Readonly<Record<string, readonly string[]>> = {
  docs: ['docs'],
  readme: ['docs'],
  contributing: ['docs'],
};

const getStagedFiles = (): string[] => {
  try {
    return execFileSync('git', ['diff', '--cached', '--name-only'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    return [];
  }
};

const scopeForFile = (file: string): string | undefined => {
  const entry = Object.entries(SCOPED_PATHS).find(([, paths]) => paths.some((path) => file.startsWith(path)));

  return entry?.[0];
};

// undefined means "no restriction": either nothing is staged, the staged files span more
// than one scope, or none of them fall under a path this table claims.
const scopeForStagedFiles = (files: string[]): string | undefined => {
  if (files.length === 0) {
    return undefined;
  }

  const scopes = new Set(files.map((file) => scopeForFile(file)));

  if (scopes.size !== 1) {
    return undefined;
  }

  const [scope] = scopes;

  return scope;
};

// Enforces the scope → path mapping above for commits confined to one directory;
// commits spanning several directories (or untracked paths) are left unrestricted.
const scopeMatchesPath: SyncRule = ({ scope }) => {
  const expectedScope = scopeForStagedFiles(getStagedFiles());

  if (!expectedScope) {
    return [true, ''];
  }

  if (scope === expectedScope) {
    return [true, ''];
  }

  const paths = SCOPED_PATHS[expectedScope].join('", "');

  return [false, `commits confined to "${paths}" must use scope "${expectedScope}" (got "${scope ?? '<none>'}")`];
};

// Restricts each tool scope to its allowed commit types, so e.g. `chore(oxlint): …` and
// `build(turbo): …` pass but `feat(oxlint): …` and `chore(turbo): …` do not. It also refuses
// the types a scope rules out: `docs(docs): …`, `docs(readme): …` and `docs(contributing): …`.
const scopeAllowedForType: SyncRule = ({ scope, type }) => {
  const forbiddenTypes = scope ? SCOPE_FORBIDDEN_TYPES[scope] : undefined;

  if (scope && type && forbiddenTypes?.includes(type)) {
    return [false, `scope "${scope}" is not used with the type "${type}": use "chore(${scope})"`];
  }

  const allowedTypes = scope ? TOOL_SCOPE_TYPES[scope] : undefined;

  if (!allowedTypes) {
    return [true, ''];
  }

  if (type && allowedTypes.includes(type)) {
    return [true, ''];
  }

  return [
    false,
    `scope "${scope}" is only allowed with the types "${allowedTypes.join('", "')}" (got "${type ?? '<none>'}")`,
  ];
};

/**
 * A number at the start of a summary: `404 instead of 405 …`, `3 queries for …`.
 */
const OPENS_WITH_NUMBER = /^\d/u;

/**
 * The summary of a `fix` names what was failing in words. One that opens with a number, most often a status code, gives
 * a value and not what was wrong with it, so it can be read as what the commit leaves. That is the one form of the
 * mistake a summary shows by its shape: the rest is for whoever reviews.
 */
const fixSubjectOpensWithWords: SyncRule = ({ type, subject }) => {
  if (type === 'fix' && OPENS_WITH_NUMBER.test(subject ?? '')) {
    return [false, 'the summary of a "fix" names the defect in words, and does not open with a number'];
  }

  return [true, ''];
};

const config: UserConfig = {
  extends: ['@commitlint/config-conventional'],
  plugins: [
    {
      rules: {
        'scope-matches-path': scopeMatchesPath,
        'scope-allowed-for-type': scopeAllowedForType,
        'fix-subject-opens-with-words': fixSubjectOpensWithWords,
      },
    },
  ],
  rules: {
    // Keep the header short enough that GitHub does not truncate it.
    'header-max-length': [2, 'always', 72],

    'scope-enum': [2, 'always', [...Object.keys(SCOPED_PATHS), ...EXTRA_SCOPES, ...Object.keys(TOOL_SCOPE_TYPES)]],
    'scope-matches-path': [2, 'always'],
    'scope-allowed-for-type': [2, 'always'],
    'fix-subject-opens-with-words': [2, 'always'],
  },
};

export default config;
