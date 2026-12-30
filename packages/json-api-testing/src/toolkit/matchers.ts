/**
 * Matchers for Elegant toolkit conventions that go beyond the JSON:API specification.
 */

import type { JsonApiIssue } from '../spec/types.js';

import { isRecord, makeIssue, toMatcherResult, type JsonApiMatcherResult } from '../spec/internal.js';

/**
 * Expected values for the toolkit pagination meta members; every given member must match exactly.
 *
 * @since 0.1.0
 */
export interface JsonApiPaginationMetaExpectation {
  totalItems?: number;
  itemCount?: number;
  itemsPerPage?: number;
  currentPage?: number;
  totalPages?: number;
}

const REQUIRED_PAGINATION_META_MEMBERS = ['totalItems', 'itemsPerPage', 'totalPages', 'currentPage'] as const;

const stringify = (value: unknown): string => JSON.stringify(value) ?? 'undefined';

const resolveMeta = (received: unknown): { meta: unknown; path: string } => {
  if (isRecord(received) && ('data' in received || 'errors' in received || 'meta' in received)) {
    return { meta: received.meta, path: '$.meta' };
  }

  return { meta: received, path: '$' };
};

const collectPaginationMetaIssues = (
  received: unknown,
  expected?: JsonApiPaginationMetaExpectation
): JsonApiIssue[] => {
  const { meta, path } = resolveMeta(received);

  if (!isRecord(meta)) {
    return [makeIssue(path, 'must be an object carrying the toolkit pagination meta')];
  }

  const issues: JsonApiIssue[] = [];

  for (const member of REQUIRED_PAGINATION_META_MEMBERS) {
    if (typeof meta[member] !== 'number') {
      issues.push(makeIssue(`${path}.${member}`, 'must be a number'));
    }
  }

  const { totalItems, itemsPerPage, totalPages } = meta;

  if (typeof totalItems === 'number' && typeof itemsPerPage === 'number' && typeof totalPages === 'number') {
    const coherentTotalPages = itemsPerPage > 0 ? Math.ceil(totalItems / itemsPerPage) : 0;

    if (totalPages !== coherentTotalPages) {
      issues.push(
        makeIssue(
          `${path}.totalPages`,
          `must be coherent with \`totalItems\` and \`itemsPerPage\` (expected ${coherentTotalPages}, received ${totalPages})`
        )
      );
    }
  }

  if (expected !== undefined) {
    for (const [member, value] of Object.entries(expected)) {
      if (value !== undefined && meta[member] !== value) {
        issues.push(makeIssue(`${path}.${member}`, `must equal ${value} (received ${stringify(meta[member])})`));
      }
    }
  }

  return issues;
};

/**
 * `expect.extend`-compatible matchers for the Elegant toolkit conventions. Registered alongside the spec matchers by
 * the `@elegantech/json-api-testing/vitest` entry.
 *
 * @since 0.1.0
 */
export const toolkitMatchers = {
  /**
   * Passes when the received value carries the toolkit pagination meta: a JSON:API document (its top-level `meta` is
   * used) or a meta object directly. Always requires `totalItems`, `itemsPerPage`, `totalPages` and `currentPage` to be
   * numbers and coherent (`totalPages === Math.ceil(totalItems / itemsPerPage)`, `0` when `itemsPerPage` is `0`);
   * `itemCount` is only checked when present in `expected`.
   *
   * This meta shape is the Elegant toolkit convention produced by `buildMeta` in `@elegantech/json-api-core` — it is
   * NOT part of the JSON:API specification.
   */
  toHaveJsonApiPaginationMeta(received: unknown, expected?: JsonApiPaginationMetaExpectation): JsonApiMatcherResult {
    return toMatcherResult(
      'to have the toolkit JSON:API pagination meta',
      collectPaginationMetaIssues(received, expected)
    );
  },
};
