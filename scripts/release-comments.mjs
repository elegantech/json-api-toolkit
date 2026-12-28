// Tells each pull request a release ships, and the issues it closes, which versions carry it.
//
// The release workflow runs it right after publishing, with the packages it published. The entry
// of each version in the changelog of its package links every change to the commit that added its
// changeset: that commit leads to the pull request that brought it, and the pull request to the
// issues it closes. Each of them gets one comment that names the released packages, with links
// to their GitHub release and to their version on npm, and the `released` label.
//
// A comment carries a hidden marker per release, so running it again for the same packages only
// adds what is missing.
//
// Usage: GH_TOKEN=… node scripts/release-comments.mjs '[{"name":"@scope/name","version":"1.2.3"}]' [--dry-run]
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';

import { repositoryFrom } from './changelog.mjs';

/**
 * @typedef {object} GitHub What the comments and the label need from GitHub.
 *
 * @property {(commit: string) => Promise<{ number: number; issues: number[] }[]>} pullRequestsOf The merged pull
 *   requests that brought a commit, each with the issues it closes.
 * @property {(number: number) => Promise<string[]>} commentsOf The comments of an issue or a pull request.
 * @property {(number: number, body: string) => Promise<void>} comment
 * @property {(number: number, label: string) => Promise<void>} label Adds a label to an issue or a pull request.
 */

/**
 * The label of what a release carries. GitHub creates it the first time, when the repository does not have it.
 */
const RELEASED_LABEL = 'released';

/**
 * @param {string} text
 */
const escapeRegExp = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/**
 * @param {string} tag
 */
const marker = (tag) => `<!-- released: ${tag} -->`;

/**
 * @param {string} repo
 * @param {string} tag
 */
const releaseUrl = (repo, tag) =>
  `https://github.com/${repo}/releases/tag/${tag
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')}`;

/**
 * @param {string} tag
 *
 * @returns {string} The page of that version on npm.
 */
const npmUrl = (tag) => {
  // The last one: the name of a scoped package starts with another.
  const at = tag.lastIndexOf('@');

  return `https://www.npmjs.com/package/${tag.slice(0, at)}/v/${tag.slice(at + 1)}`;
};

/**
 * The commits the entries of a version link to. Only the link that closes the first line of an entry counts: the one
 * the changelog generator writes.
 *
 * @param {string} changelog The content of a `CHANGELOG.md`.
 * @param {string} version
 * @param {string} repo The `owner/name` the links point to.
 *
 * @returns {string[]}
 */
export const commitsOf = (changelog, version, repo) => {
  const block = changelog.split(/^(?=## )/m).find((candidate) => candidate.split('\n', 1)[0] === `## ${version}`);

  const link = new RegExp(
    String.raw`^- .*\(\[\`[0-9a-f]+\`\]\(https://github\.com/${escapeRegExp(repo)}/commit/(?<commit>[0-9a-f]+)\)\)$`,
    'gm'
  );

  return [...new Set([...(block ?? '').matchAll(link)].flatMap((match) => match.groups?.commit ?? []))];
};

/**
 * @param {string} repo
 * @param {string[]} tags The `<package>@<version>` of each release to name.
 */
export const commentBody = (repo, tags) => {
  const links = tags.map((tag) => `[\`${tag}\`](${releaseUrl(repo, tag)}) ([npm](${npmUrl(tag)}))`);

  const list = new Intl.ListFormat('en', { type: 'conjunction' }).format(links);

  return [`🚀 Released in ${list}.`, '', ...tags.map((tag) => marker(tag))].join('\n');
};

/**
 * @param {string[]} comments The comments already there.
 * @param {string[]} tags
 *
 * @returns {string[]} The releases no comment names yet.
 */
export const pendingTags = (comments, tags) =>
  tags.filter((tag) => !comments.some((comment) => comment.includes(marker(tag))));

/**
 * @param {string} message
 */
const print = (message) => {
  process.stdout.write(`${message}\n`);
};

/**
 * Comments on every pull request and issue the releases reach, and labels it. A failure on one of them does not stop
 * the rest: they are reported together at the end.
 *
 * @param {object} options
 * @param {{ name: string; version: string; changelog: string }[]} options.releases
 * @param {string} options.repo
 * @param {GitHub} options.github
 * @param {boolean} [options.dryRun] Report the comments without writing them or the label.
 * @param {(message: string) => void} [options.log]
 */
export const announce = async ({ releases, repo, github, dryRun = false, log = print }) => {
  /**
   * The releases to name on each issue or pull request, by its number.
   *
   * @type {Map<number, Set<string>>}
   */
  const targets = new Map();

  for (const { name, version, changelog } of releases) {
    const tag = `${name}@${version}`;

    for (const commit of commitsOf(changelog, version, repo)) {
      const pullRequests = await github.pullRequestsOf(commit);

      for (const number of pullRequests.flatMap((pullRequest) => [pullRequest.number, ...pullRequest.issues])) {
        targets.set(number, (targets.get(number) ?? new Set()).add(tag));
      }
    }
  }

  /**
   * @type {Error[]}
   */
  const failures = [];

  for (const [number, tags] of [...targets].toSorted(([a], [b]) => a - b)) {
    try {
      const pending = pendingTags(await github.commentsOf(number), [...tags]);

      if (pending.length === 0) {
        log(`#${number}: already told`);
      } else if (dryRun) {
        log(`#${number}: would be told of ${pending.join(', ')}`);
      } else {
        await github.comment(number, commentBody(repo, pending));

        log(`#${number}: told of ${pending.join(', ')}`);
      }

      // Also with the comment already there: a run that failed between the two left it without the label.
      if (!dryRun) {
        await github.label(number, RELEASED_LABEL);
      }
    } catch (error) {
      failures.push(new Error(`#${number}: ${error instanceof Error ? error.message : String(error)}`));
    }
  }

  if (failures.length > 0) {
    throw new AggregateError(failures, failures.map((failure) => failure.message).join('\n'));
  }
};

const PULL_REQUESTS_OF_COMMIT = `
  query ($owner: String!, $name: String!, $commit: GitObjectID!) {
    repository(owner: $owner, name: $name) {
      object(oid: $commit) {
        ... on Commit {
          associatedPullRequests(first: 20) {
            nodes {
              number
              merged
              repository { nameWithOwner }
              closingIssuesReferences(first: 50) {
                nodes { number repository { nameWithOwner } }
              }
            }
          }
        }
      }
    }
  }
`;

const PAGE_SIZE = 100;

/**
 * @param {string} repo
 * @param {string} token
 * @param {typeof globalThis.fetch} [fetch]
 *
 * @returns {GitHub}
 */
export const githubClient = (repo, token, fetch = globalThis.fetch) => {
  const [owner, name] = repo.split('/');

  /**
   * @param {string} method
   * @param {string} url
   * @param {unknown} [body]
   *
   * @returns {Promise<any>}
   */
  const request = async (method, url, body) => {
    const response = await fetch(new URL(url, 'https://api.github.com'), {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'release-comments',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`${method} ${url} answered ${response.status}: ${await response.text()}`);
    }

    return response.json();
  };

  return {
    pullRequestsOf: async (commit) => {
      const { data, errors } = await request('POST', '/graphql', {
        query: PULL_REQUESTS_OF_COMMIT,
        variables: { owner, name, commit },
      });

      if (errors?.length > 0) {
        throw new Error(`No pull requests read for ${commit}: ${JSON.stringify(errors)}`);
      }

      /**
       * @type {{
       *   number: number;
       *   merged: boolean;
       *   repository: { nameWithOwner: string };
       *   closingIssuesReferences: { nodes: { number: number; repository: { nameWithOwner: string } }[] };
       * }[]}
       */
      const pullRequests = data.repository.object?.associatedPullRequests?.nodes ?? [];

      return pullRequests
        .filter((pullRequest) => pullRequest.merged && pullRequest.repository.nameWithOwner === repo)
        .map((pullRequest) => ({
          number: pullRequest.number,
          issues: pullRequest.closingIssuesReferences.nodes
            .filter((issue) => issue.repository.nameWithOwner === repo)
            .map((issue) => issue.number),
        }));
    },

    commentsOf: async (number) => {
      /**
       * @type {string[]}
       */
      const comments = [];

      for (let page = 1; ; page++) {
        /**
         * @type {{ body?: string }[]}
         */
        const batch = await request(
          'GET',
          `/repos/${repo}/issues/${number}/comments?per_page=${PAGE_SIZE}&page=${page}`
        );

        comments.push(...batch.map((comment) => comment.body ?? ''));

        if (batch.length < PAGE_SIZE) {
          return comments;
        }
      }
    },

    comment: async (number, body) => {
      await request('POST', `/repos/${repo}/issues/${number}/comments`, { body });
    },

    label: async (number, label) => {
      await request('POST', `/repos/${repo}/issues/${number}/labels`, { labels: [label] });
    },
  };
};

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { 'dry-run': { type: 'boolean', default: false } },
  });

  const token = process.env.GH_TOKEN;

  if (positionals.length !== 1 || !token) {
    throw new Error(
      `Usage: GH_TOKEN=… node scripts/release-comments.mjs '[{"name":"@scope/name","version":"1.2.3"}]' [--dry-run]`
    );
  }

  /**
   * @type {{ name: string; version: string }[]}
   */
  const published = JSON.parse(positionals[0] ?? '');

  /**
   * @type {{ workspaces: { packages: string[] } }}
   */
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));

  /**
   * The directory of each workspace package, by its name.
   *
   * @type {Map<string, string>}
   */
  const directories = new Map(
    manifest.workspaces.packages
      .flatMap((pattern) => globSync(path.join(pattern, 'package.json')))
      .map((file) => [JSON.parse(readFileSync(file, 'utf8')).name, path.dirname(file)])
  );

  const releases = published.map(({ name, version }) => {
    const directory = directories.get(name);

    if (directory === undefined) {
      throw new Error(`${name} is not a package of this workspace.`);
    }

    return { name, version, changelog: readFileSync(path.join(directory, 'CHANGELOG.md'), 'utf8') };
  });

  const repo = repositoryFrom(JSON.parse(readFileSync(path.join('.changeset', 'config.json'), 'utf8')).changelog[1]);

  await announce({ releases, repo, github: githubClient(repo, token), dryRun: values['dry-run'] });
}
