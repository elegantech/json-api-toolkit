import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { announce, commentBody, commitsOf, githubClient, pendingTags } from './release-comments.mjs';

const repo = 'acme/widgets';

const commit = (
  /**
   * @type {string}
   */ digit
) => digit.repeat(40);

const entry = (
  /**
   * @type {string}
   */ summary,
  /**
   * @type {string}
   */ sha
) => `- ${summary} ([\`${sha.slice(0, 7)}\`](https://github.com/${repo}/commit/${sha}))`;

const changelog = [
  '# @acme/widgets',
  '',
  '## 1.2.0',
  '',
  '### Features',
  '',
  entry('Add a widget.', commit('a')),
  '',
  `  It replaces the one of [\`ccccccc\`](https://github.com/${repo}/commit/${commit('c')}).`,
  '',
  '### Bug Fixes',
  '',
  entry('Stop losing a widget.', commit('b')),
  '- Add keywords to the manifest.',
  '',
  '## 1.1.0',
  '',
  '### Features',
  '',
  entry('Add a gadget.', commit('d')),
  '',
].join('\n');

/**
 * A GitHub that answers from what it is given and keeps what it is told to write.
 *
 * @param {object} [state]
 * @param {Record<string, { number: number; issues: number[] }[]>} [state.pullRequests] By commit.
 * @param {Record<number, string[]>} [state.comments] By issue or pull request.
 * @param {number[]} [state.locked] The issues and pull requests that refuse a comment.
 */
const fakeGitHub = ({ pullRequests = {}, comments = {}, locked = [] } = {}) => {
  /**
   * @type {{ number: number; body: string }[]}
   */
  const written = [];

  /**
   * @type {number[]}
   */
  const labeled = [];

  return {
    written,

    labeled,

    pullRequestsOf: async (
      /**
       * @type {string}
       */ sha
    ) => pullRequests[sha] ?? [],

    commentsOf: async (
      /**
       * @type {number}
       */ number
    ) => comments[number] ?? [],

    comment: async (
      /**
       * @type {number}
       */ number,
      /**
       * @type {string}
       */ body
    ) => {
      if (locked.includes(number)) {
        throw new Error('locked');
      }

      written.push({ number, body });
    },

    label: async (
      /**
       * @type {number}
       */ number,
      /**
       * @type {string}
       */ label
    ) => {
      assert.equal(label, 'released');

      labeled.push(number);
    },
  };
};

/**
 * A `fetch` that answers each request with the next of the given bodies, and keeps the requests.
 *
 * @param {unknown[]} bodies
 */
const fakeFetch = (bodies) => {
  /**
   * @type {{ url: string; method: string | undefined; body: any }[]}
   */
  const requests = [];

  /**
   * @type {typeof globalThis.fetch}
   */
  const fetch = async (url, init) => {
    requests.push({ url: String(url), method: init?.method, body: init?.body && JSON.parse(String(init.body)) });

    return Response.json(bodies.shift());
  };

  return { fetch, requests };
};

/**
 * A `fetch` GitHub refuses.
 *
 * @type {typeof globalThis.fetch}
 */
const refusedFetch = async () => new Response('Resource not accessible by integration', { status: 403 });

describe('commitsOf', () => {
  it('reads the commits of the entries of a version, and of no other', () => {
    assert.deepEqual(commitsOf(changelog, '1.2.0', repo), [commit('a'), commit('b')]);

    assert.deepEqual(commitsOf(changelog, '1.1.0', repo), [commit('d')]);
  });

  it('finds nothing for a version the changelog does not have', () => {
    assert.deepEqual(commitsOf(changelog, '1.2', repo), []);
  });

  it('leaves out the commits of another repository', () => {
    assert.deepEqual(commitsOf(changelog, '1.2.0', 'acme/gadgets'), []);
  });
});

describe('commentBody', () => {
  it('links each release and marks it', () => {
    assert.equal(
      commentBody(repo, ['@acme/widgets@1.2.0']),
      [
        '🚀 Released in [`@acme/widgets@1.2.0`](https://github.com/acme/widgets/releases/tag/%40acme/widgets%401.2.0) ([npm](https://www.npmjs.com/package/@acme/widgets/v/1.2.0)).',
        '',
        '<!-- released: @acme/widgets@1.2.0 -->',
      ].join('\n')
    );
  });

  it('names several releases in one sentence', () => {
    const [sentence] = commentBody(repo, ['a@1.0.0', 'b@1.0.0']).split('\n');

    assert.match(
      sentence ?? '',
      /^🚀 Released in \[`a@1\.0\.0`\]\(\S+\) \(\[npm\]\(\S+\/a\/v\/1\.0\.0\)\) and \[`b@1\.0\.0`\]\(\S+\) \(\[npm\]\(\S+\/b\/v\/1\.0\.0\)\)\.$/
    );
  });
});

describe('pendingTags', () => {
  it('keeps the releases no comment names yet', () => {
    const comments = ['Thanks!', commentBody(repo, ['a@1.0.0'])];

    assert.deepEqual(pendingTags(comments, ['a@1.0.0', 'b@1.0.0']), ['b@1.0.0']);
  });
});

describe('announce', () => {
  const releases = [{ name: '@acme/widgets', version: '1.2.0', changelog }];

  it('comments on the pull request of each change and on the issues it closes, and labels them', async () => {
    const github = fakeGitHub({
      pullRequests: { [commit('a')]: [{ number: 12, issues: [7, 3] }], [commit('b')]: [{ number: 9, issues: [] }] },
    });

    await announce({ releases, repo, github, log: () => {} });

    assert.deepEqual(
      github.written.map(({ number }) => number),
      [3, 7, 9, 12]
    );

    assert.equal(github.written[0]?.body, commentBody(repo, ['@acme/widgets@1.2.0']));

    assert.deepEqual(github.labeled, [3, 7, 9, 12]);
  });

  it('names in one comment every package that ships the change', async () => {
    const github = fakeGitHub({ pullRequests: { [commit('a')]: [{ number: 12, issues: [] }] } });

    const gadgets = { name: '@acme/gadgets', version: '1.2.0', changelog: `## 1.2.0\n\n${entry('Add.', commit('a'))}` };

    await announce({ releases: [...releases, gadgets], repo, github, log: () => {} });

    assert.deepEqual(github.written, [
      { number: 12, body: commentBody(repo, ['@acme/widgets@1.2.0', '@acme/gadgets@1.2.0']) },
    ]);
  });

  it('does not repeat a release a comment already names, and still labels', async () => {
    const github = fakeGitHub({
      pullRequests: { [commit('a')]: [{ number: 12, issues: [7] }] },
      comments: { 12: [commentBody(repo, ['@acme/widgets@1.2.0'])] },
    });

    await announce({ releases, repo, github, log: () => {} });

    assert.deepEqual(
      github.written.map(({ number }) => number),
      [7]
    );

    assert.deepEqual(github.labeled, [7, 12]);
  });

  it('writes nothing on a dry run', async () => {
    const github = fakeGitHub({ pullRequests: { [commit('a')]: [{ number: 12, issues: [7] }] } });

    /**
     * @type {string[]}
     */
    const lines = [];

    await announce({ releases, repo, github, dryRun: true, log: (line) => lines.push(line) });

    assert.deepEqual(github.written, []);

    assert.deepEqual(github.labeled, []);

    assert.deepEqual(lines, ['#7: would be told of @acme/widgets@1.2.0', '#12: would be told of @acme/widgets@1.2.0']);
  });

  it('goes on after a failure, and reports it at the end', async () => {
    const github = fakeGitHub({ pullRequests: { [commit('a')]: [{ number: 12, issues: [7] }] }, locked: [7] });

    await assert.rejects(announce({ releases, repo, github, log: () => {} }), /^AggregateError: #7: locked$/);

    assert.deepEqual(
      github.written.map(({ number }) => number),
      [12]
    );

    assert.deepEqual(github.labeled, [12]);
  });
});

describe('githubClient', () => {
  it('keeps the merged pull requests of the repository, with the issues of the repository they close', async () => {
    const node = (
      /**
       * @type {number}
       */ number,
      /**
       * @type {object}
       */ rest
    ) => ({
      number,
      merged: true,
      repository: { nameWithOwner: repo },
      closingIssuesReferences: { nodes: [] },
      ...rest,
    });

    const issues = [
      { number: 7, repository: { nameWithOwner: repo } },
      { number: 8, repository: { nameWithOwner: 'acme/gadgets' } },
    ];

    const { fetch, requests } = fakeFetch([
      {
        data: {
          repository: {
            object: {
              associatedPullRequests: {
                nodes: [
                  node(12, { closingIssuesReferences: { nodes: issues } }),
                  node(13, { merged: false }),
                  node(14, { repository: { nameWithOwner: 'fork/widgets' } }),
                ],
              },
            },
          },
        },
      },
    ]);

    const pullRequests = await githubClient(repo, 'token', fetch).pullRequestsOf(commit('a'));

    assert.deepEqual(pullRequests, [{ number: 12, issues: [7] }]);

    assert.deepEqual(requests[0]?.body.variables, { owner: 'acme', name: 'widgets', commit: commit('a') });
  });

  it('reads every page of comments', async () => {
    const page = Array.from({ length: 100 }, () => ({ body: 'first' }));

    const { fetch, requests } = fakeFetch([page, [{ body: 'last' }]]);

    const comments = await githubClient(repo, 'token', fetch).commentsOf(12);

    assert.equal(comments.length, 101);

    assert.equal(comments.at(-1), 'last');

    assert.deepEqual(
      requests.map(({ url }) => url),
      [
        'https://api.github.com/repos/acme/widgets/issues/12/comments?per_page=100&page=1',
        'https://api.github.com/repos/acme/widgets/issues/12/comments?per_page=100&page=2',
      ]
    );
  });

  it('labels through the labels of the issue', async () => {
    const { fetch, requests } = fakeFetch([[{ name: 'released' }]]);

    await githubClient(repo, 'token', fetch).label(12, 'released');

    assert.deepEqual(requests, [
      {
        url: 'https://api.github.com/repos/acme/widgets/issues/12/labels',
        method: 'POST',
        body: { labels: ['released'] },
      },
    ]);
  });

  it('fails on an answer that is not a success', async () => {
    const github = githubClient(repo, 'token', refusedFetch);

    await assert.rejects(github.comment(12, 'Released.'), /answered 403: Resource not/);
  });
});
