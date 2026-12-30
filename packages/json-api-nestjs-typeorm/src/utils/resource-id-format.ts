import type { ResourceClass } from '@elegantech/json-api-core';

import { findEntityColumnMetadata } from '#/entity/entity-introspection.js';
import { isIntegerColumnType, isUuidColumnType } from '#/entity/entity-metadata.js';

import { getJsonApiResourceMetadata } from './json-api-resource-type.js';

/**
 * What the id of a resource looks like in a document, where it is always a string: a UUID, the digits of an integer, or
 * any non-empty text.
 *
 * @internal
 */
export type ResourceIdFormat = 'integer' | 'string' | 'uuid';

/**
 * Digits, with an optional sign: how a document or a URL spells the id of a resource keyed by an integer.
 *
 * @internal
 */
export const INTEGER_ID_PATTERN = /^-?\d+$/;

/**
 * The format the ids of `resource` have, decided by the column behind its id property. `idPropertyType: 'integer'` of
 * `@JsonApiResource` answers where no column does: a plain resource class, or a key the application converts itself.
 *
 * @internal
 */
export const resolveResourceIdFormat = (resource: ResourceClass): ResourceIdFormat => {
  const metadata = getJsonApiResourceMetadata(resource);

  const options = findEntityColumnMetadata(resource, metadata?.idPropertyName ?? 'id')?.options;

  if (isUuidColumnType(options?.type) || options?.generated === 'uuid') {
    return 'uuid';
  }

  return isIntegerColumnType(options?.type) || metadata?.idPropertyType === 'integer' ? 'integer' : 'string';
};
