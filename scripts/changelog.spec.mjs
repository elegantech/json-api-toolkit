import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dependencyReleaseLine, groupSections, releaseLine } from './changelog.mjs';

const repo = 'acme/widgets';

describe('releaseLine', () => {
  it('takes the section from the type of the commit that added the changeset', () => {
    const line = releaseLine({
      summary: 'Keep every filter condition on a field.',
      bump: 'patch',
      repo,
      commit: 'abcdef1234',
      commitSubject: 'fix(core): dropped filter condition',
    });

    assert.equal(
      line,
      '- <!-- section:fix --> Keep every filter condition on a field. ([`abcdef1`](https://github.com/acme/widgets/commit/abcdef1234))'
    );
  });

  it('prefers a type written in the summary, and drops it from the entry', () => {
    const line = releaseLine({
      summary: 'feat: Initial release.',
      bump: 'minor',
      repo,
      commit: 'abcdef1234',
      commitSubject: 'chore(changesets): describe the initial release',
    });

    assert.match(line, /^- <!-- section:feat --> Initial release\. \(/);
  });

  it('sends a type without a section of its own to the other changes', () => {
    const line = releaseLine({
      summary: 'Add keywords to the manifest.',
      bump: 'patch',
      repo,
      commitSubject: 'chore(core): add keywords',
    });

    assert.equal(line, '- <!-- section:other --> Add keywords to the manifest.');
  });

  it('does not take a sentence with a colon for a type', () => {
    const line = releaseLine({ summary: 'Initial release: the base of the toolkit.', bump: 'minor', repo });

    assert.equal(line, '- <!-- section:other --> Initial release: the base of the toolkit.');
  });

  it('files a major bump under the breaking changes, whatever the type', () => {
    const line = releaseLine({
      summary: 'Rename an export.',
      bump: 'major',
      repo,
      commitSubject: 'feat(core): rename',
    });

    assert.equal(line, '- <!-- section:breaking --> Rename an export.');
  });

  it('indents the rest of the summary under the entry', () => {
    const line = releaseLine({
      summary: 'Add helpers.\n\n- one\n- two',
      bump: 'minor',
      repo,
      commitSubject: 'feat: x',
    });

    assert.equal(line, '- <!-- section:feat --> Add helpers.\n\n  - one\n  - two');
  });
});

describe('dependencyReleaseLine', () => {
  it('lists the updated dependencies', () => {
    assert.equal(
      dependencyReleaseLine([{ name: '@acme/core', newVersion: '1.2.3' }]),
      '- <!-- section:dependencies --> Updated dependencies\n  - @acme/core@1.2.3'
    );
  });

  it('writes nothing without updated dependencies', () => {
    assert.equal(dependencyReleaseLine([]), '');
  });
});

describe('groupSections', () => {
  const generated = [
    '# @acme/widgets',
    '',
    '## 1.1.0',
    '',
    '### Minor Changes',
    '',
    '- <!-- section:feat --> Add helpers. ([`aaaaaaa`](https://example.test/a))',
    '',
    '  - one',
    '  - two',
    '',
    '- <!-- section:other --> Reword the README.',
    '',
    '### Patch Changes',
    '',
    '- <!-- section:fix --> Keep every condition.',
    '- <!-- section:feat --> Add a matcher.',
    '- <!-- section:dependencies --> Updated dependencies',
    '  - @acme/core@1.1.0',
    '',
    '## 1.0.0',
    '',
    '### Features',
    '',
    '- First release.',
    '',
  ].join('\n');

  const grouped = [
    '# @acme/widgets',
    '',
    '## 1.1.0',
    '',
    '### Features',
    '',
    '- Add helpers. ([`aaaaaaa`](https://example.test/a))',
    '',
    '  - one',
    '  - two',
    '- Add a matcher.',
    '',
    '### Bug Fixes',
    '',
    '- Keep every condition.',
    '',
    '### Other Changes',
    '',
    '- Reword the README.',
    '',
    '### Dependencies',
    '',
    '- @acme/core@1.1.0',
    '',
    '## 1.0.0',
    '',
    '### Features',
    '',
    '- First release.',
    '',
  ].join('\n');

  it('regroups the tagged entries of a version by section, in the order of the sections', () => {
    assert.equal(groupSections(generated), grouped);
  });

  it('leaves a changelog without tagged entries as it is', () => {
    assert.equal(groupSections(grouped), grouped);
  });

  it('gives these commit types a section, and groups the rest at the end', () => {
    const types = ['ci', 'test', 'chore', 'style', 'docs', 'build', 'refactor', 'revert', 'perf', 'fix', 'feat'];

    const entries = types.map((type) =>
      releaseLine({ summary: `From ${type}.`, bump: 'patch', repo, commitSubject: `${type}(core): x` })
    );

    const headings = groupSections(['## 1.0.1', '', '### Patch Changes', '', ...entries, ''].join('\n'))
      .split('\n')
      .filter((line) => line.startsWith('### '));

    assert.deepEqual(headings, [
      '### Features',
      '### Bug Fixes',
      '### Performance Improvements',
      '### Reverts',
      '### Code Refactoring',
      '### Build System',
      '### Documentation',
      '### Other Changes',
    ]);
  });

  it('files an entry without a tag under the other changes', () => {
    const changelog = ['## 1.0.1', '', '### Patch Changes', '', '- <!-- section:fix --> One.', '- Two.', ''].join('\n');

    assert.equal(
      groupSections(changelog),
      ['## 1.0.1', '', '### Bug Fixes', '', '- One.', '', '### Other Changes', '', '- Two.', ''].join('\n')
    );
  });
});
