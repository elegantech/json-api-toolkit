import { isUUID } from 'class-validator';
import { type EntityManager, EntityNotFoundError } from 'typeorm';

import type { ClassType } from '@elegantech/json-api-core';

import { getJsonApiResourceMetadata } from './json-api-resource-type.js';
import { INTEGER_ID_PATTERN, resolveResourceIdFormat } from './resource-id-format.js';

/**
 * The databases that abort a statement over an integer its column cannot hold, and where the type of the column tells
 * its size. Elsewhere it does not: MySQL has unsigned columns and SQLite stores 64 bits whatever the type says.
 */
const POSTGRES_FAMILY: ReadonlySet<string> = new Set(['aurora-postgres', 'cockroachdb', 'postgres']);

/**
 * The size of each integer type, by the names the drivers of {@link POSTGRES_FAMILY} normalize to.
 */
const INTEGER_TYPE_BITS: ReadonlyMap<string, number> = new Map([
  ['bigint', 64],
  ['int2', 16],
  ['int4', 32],
  ['int8', 64],
  ['integer', 32],
  ['smallint', 16],
]);

/**
 * Whether the column of the key can hold the integer `id`. The driver decides the type, because the decorator may leave
 * it out: `@PrimaryGeneratedColumn()` is 32 bits in PostgreSQL and 64 in CockroachDB.
 */
const fitsIntegerColumn = (
  { connection }: EntityManager,
  entityClass: ClassType<object>,
  propertyName: string,
  id: string
): boolean => {
  if (!POSTGRES_FAMILY.has(connection.options.type)) {
    return true;
  }

  const column = connection.getMetadata(entityClass).findColumnWithPropertyName(propertyName);

  const bits = column && INTEGER_TYPE_BITS.get(connection.driver.normalizeType(column));

  return bits === undefined || BigInt.asIntN(bits, BigInt(id)) === BigInt(id);
};

/**
 * Why the key of the entity could never hold `id`, for whoever sent it. `undefined` when it could.
 */
const findIdDefect = (
  entityClass: ClassType<object>,
  propertyName: string,
  id: string,
  manager: EntityManager | undefined
): string | undefined => {
  const format = resolveResourceIdFormat(entityClass);

  if (format === 'uuid' && !isUUID(id)) {
    return 'it must be a UUID';
  }

  if (format === 'integer') {
    if (!INTEGER_ID_PATTERN.test(id)) {
      return 'it must be an integer';
    }

    if (manager !== undefined && !fitsIntegerColumn(manager, entityClass, propertyName, id)) {
      return 'it is out of range';
    }
  }

  return undefined;
};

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
 */
export const assertResolvableId = (
  entityClass: ClassType<object>,
  id: string | number,
  manager?: EntityManager
): void => {
  const idPropertyName = getJsonApiResourceMetadata(entityClass)?.idPropertyName ?? 'id';

  const idDefect = findIdDefect(entityClass, idPropertyName, String(id), manager);

  if (idDefect !== undefined) {
    throw Object.assign(new EntityNotFoundError(entityClass, { [idPropertyName]: id }), { idDefect });
  }
};
