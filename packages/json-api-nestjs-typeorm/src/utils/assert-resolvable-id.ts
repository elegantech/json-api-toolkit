import { isUUID } from 'class-validator';
import { EntityNotFoundError } from 'typeorm';

import type { ClassType } from '@elegantech/json-api-core';

import { findEntityColumnMetadata } from '#/entity/entity-introspection.js';

import { getJsonApiResourceMetadata } from './json-api-resource-type.js';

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
 * criteria a real lookup would have used. That name is a plain `string`, hence the standalone
 * `findEntityColumnMetadata` — no base class and no `keyof`-typed lookup involved.
 */
export const assertResolvableId = (entityClass: ClassType<object>, id: string | number): void => {
  const idPropertyName = getJsonApiResourceMetadata(entityClass)?.idPropertyName ?? 'id';

  const primaryColumn = findEntityColumnMetadata(entityClass, idPropertyName);

  if (!primaryColumn) {
    return;
  }

  const isUuidColumn = primaryColumn.options.type === 'uuid' || primaryColumn.options.generated === 'uuid';

  if (!isUuidColumn) {
    return;
  }

  if (typeof id !== 'string' || !isUUID(id)) {
    throw new EntityNotFoundError(entityClass, { [idPropertyName]: id });
  }
};
