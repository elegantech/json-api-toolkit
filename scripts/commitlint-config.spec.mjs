import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import config from '../commitlint.config.ts';

const rule = config.plugins[0].rules['fix-subject-opens-with-words'];

/**
 * Whether the rule lets a commit with that type and summary through.
 *
 * @param {string} type
 * @param {string} subject
 *
 * @returns {boolean}
 */
const admits = (type, subject) => rule({ type, subject })[0];

describe('commitlint: fix-subject-opens-with-words', () => {
  it('is on, as an error', () => {
    assert.deepEqual(config.rules['fix-subject-opens-with-words'], [2, 'always']);
  });

  it('refuses the summary of a fix that opens with a number, a status code or any other', () => {
    for (const subject of [
      '404 instead of 405 under a global prefix',
      '422/200 instead of 409 for a mismatched type or id',
      '3 queries for one include path',
      '1000 rows loaded for a page of 25',
    ]) {
      assert.equal(admits('fix', subject), false, subject);
    }
  });

  it('admits one that opens with words, with or without a number after them', () => {
    for (const subject of [
      'wrong status for a method under a global prefix',
      'internal error on a filter value of another type',
      'missing 405 under a global prefix',
    ]) {
      assert.equal(admits('fix', subject), true, subject);
    }
  });

  it('leaves the other types alone', () => {
    assert.equal(admits('feat', '404 for a resource that does not exist'), true);

    assert.equal(admits('chore', '404 page of the site'), true);
  });
});
