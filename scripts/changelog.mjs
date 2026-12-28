// The shape of the package changelogs, in two steps.
//
// 1. Changesets calls the default export to write each entry (`changelog` in
//    `.changeset/config.json`): the summary of a changeset and a link to the commit that added
//    it, tagged with the section the entry belongs to.
// 2. Run as a script right after `changeset version`, it regroups the entries of each version
//    under those sections (Features, Bug Fixes…), in place of the headings Changesets writes per
//    bump.
//
// The section comes from the type of the commit that added the changeset, unless the summary
// starts with a type of its own (`fix: …`). A `major` bump is always a breaking change.
//
// It takes two steps because Changesets lets a generator shape the entries, not the headings.
// The version heading stays as Changesets writes it: the release workflow finds an entry by it.
import { execFile, execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

/**
 * Sections of a version, in the order they are written.
 */
const SECTIONS = [
  ['breaking', 'Breaking Changes'],
  ['feat', 'Features'],
  ['fix', 'Bug Fixes'],
  ['perf', 'Performance Improvements'],
  ['revert', 'Reverts'],
  ['refactor', 'Code Refactoring'],
  ['build', 'Build System'],
  ['docs', 'Documentation'],
  ['other', 'Other Changes'],
  ['dependencies', 'Dependencies'],
];

/**
 * Commit types that have a section of their own; every other type goes to "Other Changes".
 */
const TYPES_WITH_SECTION = new Set(['feat', 'fix', 'perf', 'revert', 'refactor', 'build', 'docs']);

const CONVENTIONAL_HEADER =
  /^(?<type>build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]*\))?!?:\s+(?<subject>.+)$/;

const MARKER = /^- <!-- section:(?<key>[a-z]+) --> ?/;

/**
 * @param {string} key
 */
const marker = (key) => `<!-- section:${key} -->`;

/**
 * @param {unknown} options The second item of `changelog` in `.changeset/config.json`.
 *
 * @returns {string} The `owner/name` of the repository the commit links point to.
 */
export const repositoryFrom = (options) => {
  const repo = typeof options === 'object' && options !== null && 'repo' in options ? options.repo : undefined;

  if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    throw new Error(
      'The changelog generator needs the repository: set `"changelog": ["../scripts/changelog.mjs", { "repo": "owner/name" }]` in `.changeset/config.json`.'
    );
  }

  return repo;
};

/**
 * Writes the entry of a changeset. `commitSubject` is the first line of the message of the commit that added it, when
 * there is one.
 *
 * @param {{
 *   summary: string;
 *   bump: string;
 *   repo: string;
 *   commit?: string | undefined;
 *   commitSubject?: string | undefined;
 * }} entry
 */
export const releaseLine = ({ summary, bump, repo, commit, commitSubject }) => {
  const [firstLine = '', ...otherLines] = summary.split('\n').map((line) => line.trimEnd());

  const own = CONVENTIONAL_HEADER.exec(firstLine)?.groups;

  const type = own?.type ?? CONVENTIONAL_HEADER.exec(commitSubject ?? '')?.groups?.type;

  let key = 'other';

  if (bump === 'major') {
    key = 'breaking';
  } else if (type !== undefined && TYPES_WITH_SECTION.has(type)) {
    key = type;
  }

  const link = commit ? ` ([\`${commit.slice(0, 7)}\`](https://github.com/${repo}/commit/${commit}))` : '';

  const body = otherLines.map((line) => (line === '' ? '' : `  ${line}`));

  return [`- ${marker(key)} ${own?.subject ?? firstLine}${link}`, ...body].join('\n');
};

/**
 * @param {{ name: string; newVersion: string }[]} dependencies
 */
export const dependencyReleaseLine = (dependencies) =>
  dependencies.length === 0
    ? ''
    : [
        `- ${marker('dependencies')} Updated dependencies`,
        ...dependencies.map((dependency) => `  - ${dependency.name}@${dependency.newVersion}`),
      ].join('\n');

/**
 * @param {{ key: string; lines: string[] }} entry
 */
const renderEntry = ({ key, lines }) => {
  const content = lines.join('\n').trimEnd().split('\n');

  // Under its own heading, the list of dependencies needs no "Updated dependencies" line.
  return key === 'dependencies' ? content.slice(1).map((line) => line.replace(/^ {2}/, '')) : content;
};

/**
 * @param {string} block A version heading and everything under it.
 */
const groupVersion = (block) => {
  const [heading = '', ...lines] = block.split('\n');

  if (!lines.some((line) => MARKER.test(line))) {
    return block;
  }

  /**
   * @type {{ key: string; lines: string[] }[]}
   */
  const entries = [];

  for (const line of lines) {
    const tagged = MARKER.exec(line);

    if (line.startsWith('### ')) {
      continue;
    }

    if (tagged?.groups) {
      const known = SECTIONS.some(([key]) => key === tagged.groups?.key);

      entries.push({ key: known ? tagged.groups.key : 'other', lines: [`- ${line.slice(tagged[0].length)}`] });
    } else if (line.startsWith('- ')) {
      entries.push({ key: 'other', lines: [line] });
    } else {
      entries.at(-1)?.lines.push(line);
    }
  }

  const sections = SECTIONS.flatMap(([key, title]) => {
    const own = entries.filter((entry) => entry.key === key);

    return own.length === 0 ? [] : [[`### ${title}`, '', ...own.flatMap((entry) => renderEntry(entry))].join('\n')];
  });

  return [heading, ...sections].join('\n\n');
};

/**
 * Regroups the entries of every version that still carries section tags. A version without them is left as it is, so
 * running it twice changes nothing.
 *
 * @param {string} changelog The content of a `CHANGELOG.md`.
 */
export const groupSections = (changelog) => {
  if (!/^- <!-- section:[a-z]+ -->/m.test(changelog)) {
    return changelog;
  }

  // Whatever precedes the first version (the title) is a block too, and is kept as it is.
  const blocks = changelog
    .split(/^(?=## )/m)
    .map((block) => (block.startsWith('## ') ? groupVersion(block.trimEnd()) : block.trimEnd()));

  return `${blocks.filter(Boolean).join('\n\n')}\n`;
};

const run = promisify(execFile);

/**
 * @param {string} commit
 *
 * @returns {Promise<string>} The first line of the commit message.
 */
const subjectOf = async (commit) => {
  const { stdout } = await run('git', ['show', '--no-patch', '--format=%s', commit]);

  return stdout.trim();
};

export default {
  /**
   * @param {{ summary: string; commit?: string }} changeset
   * @param {string} bump
   * @param {unknown} options
   */
  getReleaseLine: async ({ summary, commit }, bump, options) => {
    const repo = repositoryFrom(options);

    const commitSubject = commit ? await subjectOf(commit) : undefined;

    return releaseLine({ summary, bump, repo, commit, commitSubject });
  },

  /**
   * @param {unknown} _changesets
   * @param {{ name: string; newVersion: string }[]} dependencies
   */
  getDependencyReleaseLine: (_changesets, dependencies) => dependencyReleaseLine(dependencies),
};

if (import.meta.main) {
  /**
   * @type {{ workspaces: { packages: string[] } }}
   */
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));

  const regrouped = manifest.workspaces.packages
    .flatMap((pattern) => globSync(path.join(pattern, 'CHANGELOG.md')))
    .filter((file) => {
      const before = readFileSync(file, 'utf8');

      const after = groupSections(before);

      if (after !== before) {
        writeFileSync(file, after);
      }

      return after !== before;
    });

  if (regrouped.length > 0) {
    execFileSync(path.join('node_modules', '.bin', 'oxfmt'), regrouped, { stdio: 'inherit' });
  }
}
