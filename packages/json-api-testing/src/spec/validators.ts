/**
 * Structured JSON:API validators — the single source of truth the assertions and matchers build on. Each validator
 * returns the list of specification violations found (an empty array means the value is valid) instead of throwing.
 */

import type { JsonApiIssue, ValidateOptions } from './types.js';

import {
  resolveVersion,
  validateContentTypeAt,
  validateDocumentAt,
  validateErrorObjectAt,
  validateResourceIdentifierAt,
  validateResourceObjectAt,
} from './internal.js';

/**
 * Validates a complete top-level JSON:API document: top-level member rules (`data`/`errors`/`meta` presence and
 * exclusivity, `included` requiring `data`, no unknown members), primary data, errors, links, `jsonapi` and
 * `included`.
 *
 * @since 0.1.0
 */
export const validateJsonApiDocument = (doc: unknown, options?: ValidateOptions): JsonApiIssue[] =>
  validateDocumentAt(doc, '$', resolveVersion(options));

/**
 * Validates a resource object: identification (`type`, `id`, and `lid` under JSON:API 1.1), the shared field namespace
 * of `attributes` and `relationships`, relationship objects, links and meta.
 *
 * @since 0.1.0
 */
export const validateJsonApiResourceObject = (value: unknown, options?: ValidateOptions): JsonApiIssue[] =>
  validateResourceObjectAt(value, '$', resolveVersion(options));

/**
 * Validates a resource identifier object: `type` plus `id` (or `lid` under JSON:API 1.1), with no `attributes` or
 * `relationships` members.
 *
 * @since 0.1.0
 */
export const validateJsonApiResourceIdentifier = (value: unknown, options?: ValidateOptions): JsonApiIssue[] =>
  validateResourceIdentifierAt(value, '$', resolveVersion(options));

/**
 * Validates an error object: at least one specified member, a string `status`, and a `source` restricted to
 * `pointer`/`parameter`/`header`.
 *
 * @since 0.1.0
 */
export const validateJsonApiErrorObject = (value: unknown, options?: ValidateOptions): JsonApiIssue[] =>
  validateErrorObjectAt(value, '$', resolveVersion(options));

/**
 * Validates a `Content-Type` header value against the JSON:API media type (a missing header is an issue). Media type
 * parameters are rejected under JSON:API 1.0; under 1.1 only `ext` and `profile` are allowed.
 *
 * @since 0.1.0
 */
export const validateJsonApiContentType = (header?: string, options?: ValidateOptions): JsonApiIssue[] =>
  validateContentTypeAt(header, 'content-type', resolveVersion(options));
