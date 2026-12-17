import { isUUID } from 'class-validator';
import { EntityNotFoundError } from 'typeorm';

import type { ClassType } from '@elegantech/json-api-core';

import { getJsonApiResourceMetadata } from './json-api-resource-type.js';
import { resolveResourceIdFormat } from './resource-id-format.js';

/**
 * Refuses — as a `404` — an id that the entity's `uuid` primary key could never hold. A no-op when the key is not a
 * uuid, or when the entity has no such column.
 *
 * The point is that a malformed id is **not found**, not a server error: handed straight to Postgres it aborts the
 * statement with `invalid input syntax for type uuid` (SQLSTATE `22P02`), which surfaces as a `500` and tells a caller
 * nothing. `CrudServiceBase` applies this to a resource's own id on every id-addressed operation; a service must apply
 * it itself whenever an id arrives from the path and is used to look up **another** entity — typically the parent of a
 * nested route, before its existence check.
 *
 * Reads the `@JsonApiResource` metadata for the id property name so the raised `EntityNotFoundError` names the same
 * criteria a real lookup would have used.
 */
export const assertResolvableId = (entityClass: ClassType<object>, id: string | number): void => {
  if (resolveResourceIdFormat(entityClass) !== 'uuid') {
    return;
  }

  if (typeof id !== 'string' || !isUUID(id)) {
    const idPropertyName = getJsonApiResourceMetadata(entityClass)?.idPropertyName ?? 'id';

    throw new EntityNotFoundError(entityClass, { [idPropertyName]: id });
  }
};
