/**
 * Runner-agnostic matcher functions compatible with `expect.extend` in both Vitest and Jest. Import the
 * `@elegantech/json-api-testing/vitest` entry to register them (with typings) in a Vitest setup file, or pass
 * {@link jsonApiMatchers} to `expect.extend` yourself.
 */

import type { IJsonApiError } from '@elegantech/json-api-core';

import type { JsonApiIssue, ValidateOptions } from './types.js';

import {
  isRecord,
  isSubsetMatch,
  makeIssue,
  resolveVersion,
  toMatcherResult,
  validateErrorObjectAt,
  validateLinkAt,
  type JsonApiMatcherResult,
} from './internal.js';
import {
  validateJsonApiContentType,
  validateJsonApiDocument,
  validateJsonApiResourceIdentifier,
  validateJsonApiResourceObject,
} from './validators.js';

export type { JsonApiMatcherResult } from './internal.js';

const PAGINATION_LINK_KEYS = ['first', 'last', 'prev', 'next'] as const;

type PaginationLinkKey = (typeof PAGINATION_LINK_KEYS)[number];

/**
 * Expectation per pagination link: `true` requires the link to be present and non-null, `null` requires it to be
 * present and explicitly null, and a string requires an exact URL match (against the string link or a link object's
 * `href`).
 *
 * @since 0.1.0
 */
export type PaginationLinksExpectation = Partial<Record<PaginationLinkKey, true | null | string>>;

const extractContentTypeHeader = (received: unknown): string | undefined => {
  if (typeof received === 'string') {
    return received;
  }

  if (isRecord(received) && isRecord(received.headers)) {
    for (const [name, value] of Object.entries(received.headers)) {
      if (name.toLowerCase() === 'content-type' && typeof value === 'string') {
        return value;
      }
    }
  }

  return undefined;
};

const collectErrorsIssues = (received: unknown, expected?: ReadonlyArray<Partial<IJsonApiError>>): JsonApiIssue[] => {
  if (!isRecord(received)) {
    return [makeIssue('$', 'must be an object', 'document-structure')];
  }

  if (!Array.isArray(received.errors)) {
    return [makeIssue('$.errors', 'must be an array of error objects', 'document-top-level')];
  }

  const actualErrors: unknown[] = received.errors;

  if (actualErrors.length === 0) {
    return [makeIssue('$.errors', 'must contain at least one error object')];
  }

  const version = resolveVersion();

  const issues: JsonApiIssue[] = [];

  for (const [index, entry] of actualErrors.entries()) {
    issues.push(...validateErrorObjectAt(entry, `$.errors[${index}]`, version));
  }

  if (expected !== undefined) {
    for (const [index, partial] of expected.entries()) {
      if (!actualErrors.some((candidate) => isSubsetMatch(partial, candidate))) {
        issues.push(
          makeIssue('$.errors', `must contain an error matching expected[${index}]: ${JSON.stringify(partial)}`)
        );
      }
    }
  }

  return issues;
};

const resolveLinkUrl = (value: unknown): string | null | undefined => {
  if (typeof value === 'string' || value === null) {
    return value;
  }

  return isRecord(value) && typeof value.href === 'string' ? value.href : undefined;
};

const collectPaginationLinksIssues = (received: unknown, expected?: PaginationLinksExpectation): JsonApiIssue[] => {
  if (!isRecord(received)) {
    return [makeIssue('$', 'must be an object', 'document-structure')];
  }

  const links: unknown = received.links;

  if (!isRecord(links)) {
    return [makeIssue('$.links', 'must be an object', 'fetching-pagination')];
  }

  const version = resolveVersion();

  const issues: JsonApiIssue[] = [];

  for (const key of PAGINATION_LINK_KEYS) {
    if (key in links) {
      issues.push(...validateLinkAt(links[key], `$.links.${key}`, version));
    }
  }

  if (expected === undefined) {
    if (!PAGINATION_LINK_KEYS.some((key) => key in links)) {
      issues.push(
        makeIssue(
          '$.links',
          'must contain at least one pagination link (`first`, `last`, `prev` or `next`)',
          'fetching-pagination'
        )
      );
    }

    return issues;
  }

  for (const key of PAGINATION_LINK_KEYS) {
    const expectation = expected[key];

    if (expectation === undefined) {
      continue;
    }

    if (!(key in links)) {
      issues.push(makeIssue(`$.links.${key}`, 'is missing', 'fetching-pagination'));

      continue;
    }

    const url = resolveLinkUrl(links[key]);

    if (expectation === true) {
      if (url === null || url === undefined) {
        issues.push(makeIssue(`$.links.${key}`, 'must be present and non-null', 'fetching-pagination'));
      }
    } else if (expectation === null) {
      if (links[key] !== null) {
        issues.push(makeIssue(`$.links.${key}`, 'must be null', 'fetching-pagination'));
      }
    } else if (url !== expectation) {
      issues.push(
        makeIssue(
          `$.links.${key}`,
          `must equal \`${expectation}\` (received \`${String(url)}\`)`,
          'fetching-pagination'
        )
      );
    }
  }

  return issues;
};

/**
 * `expect.extend`-compatible matchers over the JSON:API validators. Each matcher reports the full list of issues in its
 * failure message and supports `.not` negation.
 *
 * @since 0.1.0
 */
export const jsonApiMatchers = {
  /**
   * Passes when the received value is a valid top-level JSON:API document.
   */
  toBeJsonApiDocument(received: unknown, options?: ValidateOptions): JsonApiMatcherResult {
    return toMatcherResult('to be a valid JSON:API document', validateJsonApiDocument(received, options));
  },

  /**
   * Passes when the received value is a valid JSON:API resource object.
   */
  toBeJsonApiResourceObject(received: unknown, options?: ValidateOptions): JsonApiMatcherResult {
    return toMatcherResult('to be a valid JSON:API resource object', validateJsonApiResourceObject(received, options));
  },

  /**
   * Passes when the received value is a valid JSON:API resource identifier object.
   */
  toBeJsonApiResourceIdentifier(received: unknown, options?: ValidateOptions): JsonApiMatcherResult {
    return toMatcherResult(
      'to be a valid JSON:API resource identifier object',
      validateJsonApiResourceIdentifier(received, options)
    );
  },

  /**
   * Passes when the received value is a JSON:API error envelope (`{ errors: [...] }` with at least one valid error
   * object). When `expected` is given, each expected partial must additionally subset-match at least one actual error.
   */
  toHaveJsonApiErrors(received: unknown, expected?: ReadonlyArray<Partial<IJsonApiError>>): JsonApiMatcherResult {
    return toMatcherResult('to have JSON:API errors', collectErrorsIssues(received, expected));
  },

  /**
   * Passes when the received value carries the JSON:API media type. Accepts a raw header string or a header-bearing
   * object such as a supertest `Response` (its `headers` record is searched case-insensitively for `content-type`).
   */
  toHaveJsonApiContentType(received: unknown, options?: ValidateOptions): JsonApiMatcherResult {
    return toMatcherResult(
      'to have the JSON:API content type',
      validateJsonApiContentType(extractContentTypeHeader(received), options)
    );
  },

  /**
   * Passes when the received document has a top-level `links` object with pagination links. Without `expected`, at
   * least one of `first`/`last`/`prev`/`next` must be present (and every present one must be a valid link); with
   * `expected`, each entry is checked per {@link PaginationLinksExpectation}.
   */
  toHavePaginationLinks(received: unknown, expected?: PaginationLinksExpectation): JsonApiMatcherResult {
    return toMatcherResult('to have JSON:API pagination links', collectPaginationLinksIssues(received, expected));
  },
};
