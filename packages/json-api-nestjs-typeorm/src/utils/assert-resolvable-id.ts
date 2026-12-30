import { type EntityManager, EntityNotFoundError } from 'typeorm';

import type { ClassType } from '@elegantech/json-api-core';

import { findIdDefect } from './find-id-defect.js';
import { getJsonApiResourceMetadata } from './json-api-resource-type.js';

/**
 * Refuses — as a `404` — an id that the entity's primary key could never hold: anything but a uuid when the key is one,
 * and anything but digits, with an optional sign, when it is an integer. With `manager`, also an integer too large for
 * the column. A no-op when the key is neither.
 *
 * The point is that a malformed id is **not found**, not a server error: handed straight to Postgres it aborts the
 * statement with `invalid input syntax` (SQLSTATE `22P02`) or `out of range` (`22003`), which surfaces as a `500` and
 * tells a caller nothing. `CrudServiceBase` applies this to a resource's own id on every id-addressed operation; a
 * service must apply it itself whenever an id arrives from the path and is used to look up **another** entity —
 * typically the parent of a nested route, before its existence check.
 *
 * Reads the `@JsonApiResource` metadata for the id property name so the raised `EntityNotFoundError` names the same
 * criteria a real lookup would have used. The error also carries the reason, as `idDefect`, and the filters answer it
 * with a code of its own, `json-api/INVALID_RESOURCE_ID`: a client that built the URL wrong can tell it from a resource
 * that is gone.
 *
 * @since 0.1.0
 */
export const assertResolvableId = (
  entityClass: ClassType<object>,
  id: string | number,
  manager?: EntityManager
): void => {
  const idDefect = findIdDefect(entityClass, String(id), manager);

  if (idDefect !== undefined) {
    const idPropertyName = getJsonApiResourceMetadata(entityClass)?.idPropertyName ?? 'id';

    throw Object.assign(new EntityNotFoundError(entityClass, { [idPropertyName]: id }), { idDefect });
  }
};
