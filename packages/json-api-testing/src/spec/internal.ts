/**
 * Internal building blocks shared by the validators, assertions and matchers. Not part of the public API: the package
 * `exports` map only exposes the entry barrels, so this module cannot be deep-imported by consumers.
 */

import {
  JSON_API_MEDIA_TYPE,
  JSON_API_VERSION_1_0,
  JSON_API_VERSION_1_1,
  JSON_API_VERSION_DEFAULT,
  type JsonApiVersion,
} from '@elegantech/json-api-core';

import type { JsonApiIssue, ValidateOptions } from './types.js';

/**
 * @internal
 */
export type UnknownRecord = Record<string, unknown>;

/**
 * @internal
 */
export const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * @internal
 */
export const resolveVersion = (options?: ValidateOptions): JsonApiVersion =>
  options?.version ?? JSON_API_VERSION_DEFAULT;

/**
 * @internal
 */
export const makeIssue = (path: string, message: string, spec?: string): JsonApiIssue =>
  spec === undefined ? { path, message } : { path, message, spec };

/**
 * @internal
 */
export const formatIssues = (issues: readonly JsonApiIssue[]): string =>
  issues.map((entry) => `${entry.path}: ${entry.message}`).join('\n');

/**
 * Result shape understood by both Vitest's and Jest's `expect.extend`.
 *
 * @since 0.1.0
 */
export interface JsonApiMatcherResult {
  pass: boolean;
  message: () => string;
}

/**
 * Builds an `expect.extend`-compatible result from a list of issues: it passes when there are none, and the message
 * covers both the positive failure (listing the issues) and the `.not` negation.
 *
 * @internal
 */
export const toMatcherResult = (phrase: string, issues: readonly JsonApiIssue[]): JsonApiMatcherResult => ({
  pass: issues.length === 0,
  message: () =>
    issues.length === 0 ? `expected value not ${phrase}` : `expected value ${phrase}:\n${formatIssues(issues)}`,
});

/**
 * Recursive subset comparison: plain objects match when every expected member matches, arrays require equal length and
 * element-wise matches, and everything else is compared with `Object.is`.
 *
 * @internal
 */
export const isSubsetMatch = (expected: unknown, actual: unknown): boolean => {
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((entry, index) => isSubsetMatch(entry, actual[index]))
    );
  }

  if (isRecord(expected)) {
    return (
      isRecord(actual) &&
      Object.entries(expected).every(([key, entry]) => key in actual && isSubsetMatch(entry, actual[key]))
    );
  }

  return Object.is(expected, actual);
};

const LINK_OBJECT_MEMBERS_1_0 = new Set(['href', 'meta']);

const LINK_OBJECT_MEMBERS_1_1 = new Set(['href', 'rel', 'describedby', 'title', 'type', 'hreflang', 'meta']);

/**
 * @internal
 */
export const validateLinkAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (value === null || typeof value === 'string') {
    return [];
  }

  if (!isRecord(value)) {
    return [makeIssue(path, 'must be a string, null or a link object', 'document-links')];
  }

  const issues: JsonApiIssue[] = [];

  if (typeof value.href !== 'string') {
    issues.push(makeIssue(`${path}.href`, 'must be a string', 'document-links'));
  }

  const allowedMembers = version === JSON_API_VERSION_1_1 ? LINK_OBJECT_MEMBERS_1_1 : LINK_OBJECT_MEMBERS_1_0;

  for (const member of Object.keys(value)) {
    if (!allowedMembers.has(member)) {
      issues.push(
        makeIssue(`${path}.${member}`, `is not a valid link object member in JSON:API ${version}`, 'document-links')
      );
    }
  }

  return issues;
};

/**
 * @internal
 */
export const validateLinksObjectAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (!isRecord(value)) {
    return [makeIssue(path, 'must be an object', 'document-links')];
  }

  const issues: JsonApiIssue[] = [];

  for (const [name, link] of Object.entries(value)) {
    issues.push(...validateLinkAt(link, `${path}.${name}`, version));
  }

  return issues;
};

const validateMetaAt = (value: unknown, path: string): JsonApiIssue[] =>
  isRecord(value) ? [] : [makeIssue(path, 'must be an object', 'document-meta')];

const validateTypeMemberAt = (value: UnknownRecord, path: string, spec: string): JsonApiIssue[] =>
  typeof value.type === 'string' && value.type.length > 0
    ? []
    : [makeIssue(`${path}.type`, 'must be a non-empty string', spec)];

const validateIdentificationAt = (
  value: UnknownRecord,
  path: string,
  version: JsonApiVersion,
  spec: string
): JsonApiIssue[] => {
  const issues: JsonApiIssue[] = [];

  if ('lid' in value) {
    if (version === JSON_API_VERSION_1_0) {
      issues.push(makeIssue(`${path}.lid`, 'is not supported in JSON:API 1.0', spec));
    } else if (typeof value.lid !== 'string') {
      issues.push(makeIssue(`${path}.lid`, 'must be a string', spec));
    }
  }

  if ('id' in value) {
    if (typeof value.id !== 'string') {
      issues.push(makeIssue(`${path}.id`, 'must be a string', spec));
    }
  } else if (version !== JSON_API_VERSION_1_1 || typeof value.lid !== 'string') {
    issues.push(
      makeIssue(
        `${path}.id`,
        'is required (only client-generated resources may carry `lid` instead, under JSON:API 1.1)',
        spec
      )
    );
  }

  return issues;
};

/**
 * @internal
 */
export const validateResourceIdentifierAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (!isRecord(value)) {
    return [makeIssue(path, 'must be an object', 'document-resource-identifier-objects')];
  }

  const issues: JsonApiIssue[] = [
    ...validateTypeMemberAt(value, path, 'document-resource-identifier-objects'),
    ...validateIdentificationAt(value, path, version, 'document-resource-identifier-objects'),
  ];

  if ('attributes' in value) {
    issues.push(
      makeIssue(
        `${path}.attributes`,
        'must not be present on a resource identifier object',
        'document-resource-identifier-objects'
      )
    );
  }

  if ('relationships' in value) {
    issues.push(
      makeIssue(
        `${path}.relationships`,
        'must not be present on a resource identifier object',
        'document-resource-identifier-objects'
      )
    );
  }

  if ('meta' in value) {
    issues.push(...validateMetaAt(value.meta, `${path}.meta`));
  }

  return issues;
};

const validateRelationshipDataAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (value === null) {
    return [];
  }

  if (Array.isArray(value)) {
    const issues: JsonApiIssue[] = [];

    for (const [index, entry] of value.entries()) {
      issues.push(...validateResourceIdentifierAt(entry, `${path}[${index}]`, version));
    }

    return issues;
  }

  return validateResourceIdentifierAt(value, path, version);
};

/**
 * @internal
 */
export const validateRelationshipAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (!isRecord(value)) {
    return [makeIssue(path, 'must be an object', 'document-resource-object-relationships')];
  }

  const issues: JsonApiIssue[] = [];

  if (!('links' in value) && !('data' in value) && !('meta' in value)) {
    issues.push(
      makeIssue(
        path,
        'must contain at least one of `links`, `data` or `meta`',
        'document-resource-object-relationships'
      )
    );
  }

  if ('data' in value) {
    issues.push(...validateRelationshipDataAt(value.data, `${path}.data`, version));
  }

  if ('links' in value) {
    issues.push(...validateLinksObjectAt(value.links, `${path}.links`, version));
  }

  if ('meta' in value) {
    issues.push(...validateMetaAt(value.meta, `${path}.meta`));
  }

  return issues;
};

/**
 * @internal
 */
export const validateResourceObjectAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (!isRecord(value)) {
    return [makeIssue(path, 'must be an object', 'document-resource-objects')];
  }

  const issues: JsonApiIssue[] = [
    ...validateTypeMemberAt(value, path, 'document-resource-object-identification'),
    ...validateIdentificationAt(value, path, version, 'document-resource-object-identification'),
  ];

  const relationships = isRecord(value.relationships) ? value.relationships : {};

  if ('attributes' in value) {
    if (isRecord(value.attributes)) {
      for (const field of Object.keys(value.attributes)) {
        if (field === 'id' || field === 'type') {
          issues.push(
            makeIssue(
              `${path}.attributes.${field}`,
              'must not be named `id` or `type` (reserved for resource identification)',
              'document-resource-object-fields'
            )
          );
        } else if (Object.hasOwn(relationships, field)) {
          issues.push(
            makeIssue(
              `${path}.attributes.${field}`,
              'collides with a relationship of the same name (attributes and relationships share a common field namespace)',
              'document-resource-object-fields'
            )
          );
        }
      }
    } else {
      issues.push(makeIssue(`${path}.attributes`, 'must be an object', 'document-resource-object-attributes'));
    }
  }

  if ('relationships' in value) {
    if (isRecord(value.relationships)) {
      for (const [name, relationship] of Object.entries(value.relationships)) {
        issues.push(...validateRelationshipAt(relationship, `${path}.relationships.${name}`, version));
      }
    } else {
      issues.push(makeIssue(`${path}.relationships`, 'must be an object', 'document-resource-object-relationships'));
    }
  }

  if ('links' in value) {
    issues.push(...validateLinksObjectAt(value.links, `${path}.links`, version));
  }

  if ('meta' in value) {
    issues.push(...validateMetaAt(value.meta, `${path}.meta`));
  }

  return issues;
};

const ERROR_OBJECT_MEMBERS = ['id', 'links', 'status', 'code', 'title', 'detail', 'source', 'meta'] as const;

const ERROR_SOURCE_MEMBERS = new Set(['pointer', 'parameter', 'header']);

/**
 * @internal
 */
export const validateErrorObjectAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (!isRecord(value)) {
    return [makeIssue(path, 'must be an object', 'error-objects')];
  }

  const issues: JsonApiIssue[] = [];

  if (!ERROR_OBJECT_MEMBERS.some((member) => member in value)) {
    issues.push(
      makeIssue(
        path,
        'must contain at least one of `id`, `links`, `status`, `code`, `title`, `detail`, `source` or `meta`',
        'error-objects'
      )
    );
  }

  if ('status' in value && typeof value.status !== 'string') {
    issues.push(
      makeIssue(`${path}.status`, 'must be a string (the HTTP status code expressed as a string)', 'error-objects')
    );
  }

  if ('source' in value) {
    if (isRecord(value.source)) {
      for (const member of Object.keys(value.source)) {
        if (!ERROR_SOURCE_MEMBERS.has(member)) {
          issues.push(
            makeIssue(
              `${path}.source.${member}`,
              'is not a valid error source member (`pointer`, `parameter` or `header`)',
              'error-objects'
            )
          );
        }
      }
    } else {
      issues.push(makeIssue(`${path}.source`, 'must be an object', 'error-objects'));
    }
  }

  if ('links' in value) {
    issues.push(...validateLinksObjectAt(value.links, `${path}.links`, version));
  }

  if ('meta' in value) {
    issues.push(...validateMetaAt(value.meta, `${path}.meta`));
  }

  return issues;
};

const validatePrimaryDataAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (value === null) {
    return [];
  }

  if (Array.isArray(value)) {
    const issues: JsonApiIssue[] = [];

    for (const [index, entry] of value.entries()) {
      issues.push(...validateResourceObjectAt(entry, `${path}[${index}]`, version));
    }

    return issues;
  }

  // A bare resource identifier is also a valid (minimal) resource object, so this covers identifier documents too.
  return validateResourceObjectAt(value, path, version);
};

const DOCUMENT_MEMBERS = new Set(['data', 'errors', 'meta', 'jsonapi', 'links', 'included']);

/**
 * @internal
 */
export const validateDocumentAt = (value: unknown, path: string, version: JsonApiVersion): JsonApiIssue[] => {
  if (!isRecord(value)) {
    return [makeIssue(path, 'must be an object', 'document-structure')];
  }

  const issues: JsonApiIssue[] = [];

  const hasData = 'data' in value;

  const hasErrors = 'errors' in value;

  if (!hasData && !hasErrors && !('meta' in value)) {
    issues.push(makeIssue(path, 'must contain at least one of `data`, `errors` or `meta`', 'document-top-level'));
  }

  if (hasData && hasErrors) {
    issues.push(makeIssue(path, 'must not contain both `data` and `errors`', 'document-top-level'));
  }

  if ('included' in value && !hasData) {
    issues.push(makeIssue(`${path}.included`, 'must not be present without `data`', 'document-top-level'));
  }

  for (const member of Object.keys(value)) {
    if (!DOCUMENT_MEMBERS.has(member)) {
      issues.push(makeIssue(`${path}.${member}`, 'is not a valid top-level member', 'document-top-level'));
    }
  }

  if (hasData) {
    issues.push(...validatePrimaryDataAt(value.data, `${path}.data`, version));
  }

  if (hasErrors) {
    if (Array.isArray(value.errors)) {
      for (const [index, entry] of value.errors.entries()) {
        issues.push(...validateErrorObjectAt(entry, `${path}.errors[${index}]`, version));
      }
    } else {
      issues.push(makeIssue(`${path}.errors`, 'must be an array of error objects', 'document-top-level'));
    }
  }

  if ('meta' in value) {
    issues.push(...validateMetaAt(value.meta, `${path}.meta`));
  }

  if ('jsonapi' in value) {
    if (isRecord(value.jsonapi)) {
      if ('version' in value.jsonapi && typeof value.jsonapi.version !== 'string') {
        issues.push(makeIssue(`${path}.jsonapi.version`, 'must be a string', 'document-jsonapi-object'));
      }
    } else {
      issues.push(makeIssue(`${path}.jsonapi`, 'must be an object', 'document-jsonapi-object'));
    }
  }

  if ('links' in value) {
    issues.push(...validateLinksObjectAt(value.links, `${path}.links`, version));
  }

  if ('included' in value) {
    if (Array.isArray(value.included)) {
      for (const [index, entry] of value.included.entries()) {
        issues.push(...validateResourceObjectAt(entry, `${path}.included[${index}]`, version));
      }
    } else {
      issues.push(makeIssue(`${path}.included`, 'must be an array of resource objects', 'document-compound'));
    }
  }

  return issues;
};

const ALLOWED_MEDIA_TYPE_PARAMETERS_1_1 = new Set(['ext', 'profile']);

/**
 * @internal
 */
export const validateContentTypeAt = (
  header: string | undefined,
  path: string,
  version: JsonApiVersion
): JsonApiIssue[] => {
  if (header === undefined) {
    return [
      makeIssue(path, `is missing; expected the JSON:API media type \`${JSON_API_MEDIA_TYPE}\``, 'content-negotiation'),
    ];
  }

  const [mediaType, ...parameterSegments] = header.split(';');

  const issues: JsonApiIssue[] = [];

  if (mediaType.trim().toLowerCase() !== JSON_API_MEDIA_TYPE) {
    issues.push(
      makeIssue(
        path,
        `must be the JSON:API media type \`${JSON_API_MEDIA_TYPE}\` (received \`${header}\`)`,
        'content-negotiation'
      )
    );
  }

  for (const segment of parameterSegments) {
    const name = segment.split('=')[0].trim().toLowerCase();

    if (name.length === 0) {
      continue;
    }

    if (version === JSON_API_VERSION_1_0) {
      issues.push(
        makeIssue(
          path,
          `must not carry media type parameters in JSON:API 1.0 (received \`${name}\`)`,
          'content-negotiation'
        )
      );
    } else if (!ALLOWED_MEDIA_TYPE_PARAMETERS_1_1.has(name)) {
      issues.push(
        makeIssue(
          path,
          `must not carry the media type parameter \`${name}\` (only \`ext\` and \`profile\` are allowed in JSON:API 1.1)`,
          'content-negotiation'
        )
      );
    }
  }

  return issues;
};
