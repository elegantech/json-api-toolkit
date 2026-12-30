import type { EntityManager } from 'typeorm';

import { isUUID } from 'class-validator';

import type { ClassType } from '@elegantech/json-api-core';

import { fitsNumberColumn } from './fits-number-column.js';
import { getJsonApiResourceMetadata } from './json-api-resource-type.js';
import { INTEGER_ID_PATTERN, resolveResourceIdFormat } from './resource-id-format.js';

/**
 * Why the key of the entity could never hold `id`, in words for whoever sent it, or `undefined` when it could. The size
 * of an integer is checked only with `manager`.
 *
 * @internal
 */
export const findIdDefect = (
  entityClass: ClassType<object>,
  id: string,
  manager?: EntityManager
): string | undefined => {
  const format = resolveResourceIdFormat(entityClass);

  if (format === 'uuid' && !isUUID(id)) {
    return 'it must be a UUID';
  }

  if (format === 'integer') {
    const idPropertyName = getJsonApiResourceMetadata(entityClass)?.idPropertyName ?? 'id';

    if (!INTEGER_ID_PATTERN.test(id)) {
      return 'it must be an integer';
    }

    if (manager !== undefined && !fitsNumberColumn(manager, entityClass, idPropertyName, id)) {
      return 'it is out of range';
    }
  }

  return undefined;
};
