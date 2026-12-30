/**
 * Throwing assertions over the structured validators: each one narrows the asserted value's type and throws an `Error`
 * listing every issue found (one per line, as `path: message`).
 */

import type { IJsonApiError, IJsonApiResourceData } from '@elegantech/json-api-core';

import type { JsonApiDocument, JsonApiIssue, JsonApiResourceIdentifier, ValidateOptions } from './types.js';

import { formatIssues } from './internal.js';
import {
  validateJsonApiContentType,
  validateJsonApiDocument,
  validateJsonApiErrorObject,
  validateJsonApiResourceIdentifier,
  validateJsonApiResourceObject,
} from './validators.js';

function assertNoIssues(issues: readonly JsonApiIssue[], label: string): void {
  if (issues.length > 0) {
    throw new Error(`Invalid ${label}:\n${formatIssues(issues)}`);
  }
}

/**
 * Asserts that `doc` is a valid top-level JSON:API document, narrowing it to {@link JsonApiDocument}.
 *
 * @since 0.1.0
 */
export function assertJsonApiDocument(doc: unknown, options?: ValidateOptions): asserts doc is JsonApiDocument {
  assertNoIssues(validateJsonApiDocument(doc, options), 'JSON:API document');
}

/**
 * Asserts that `value` is a valid resource object, narrowing it to the core `IJsonApiResourceData` type. Note that
 * JSON:API 1.1 client-generated resources identified only by `lid` pass validation even though the core type declares
 * `id` as required.
 *
 * @since 0.1.0
 */
export function assertJsonApiResourceObject(
  value: unknown,
  options?: ValidateOptions
): asserts value is IJsonApiResourceData {
  assertNoIssues(validateJsonApiResourceObject(value, options), 'JSON:API resource object');
}

/**
 * Asserts that `value` is a valid resource identifier object, narrowing it to {@link JsonApiResourceIdentifier}.
 *
 * @since 0.1.0
 */
export function assertJsonApiResourceIdentifier(
  value: unknown,
  options?: ValidateOptions
): asserts value is JsonApiResourceIdentifier {
  assertNoIssues(validateJsonApiResourceIdentifier(value, options), 'JSON:API resource identifier object');
}

/**
 * Asserts that `value` is a valid error object, narrowing it to the core `IJsonApiError` type.
 *
 * @since 0.1.0
 */
export function assertJsonApiErrorObject(value: unknown, options?: ValidateOptions): asserts value is IJsonApiError {
  assertNoIssues(validateJsonApiErrorObject(value, options), 'JSON:API error object');
}

/**
 * Asserts that `header` carries the JSON:API media type, narrowing it to `string`.
 *
 * @since 0.1.0
 */
export function assertJsonApiContentType(header?: string, options?: ValidateOptions): asserts header is string {
  assertNoIssues(validateJsonApiContentType(header, options), 'JSON:API content type');
}
