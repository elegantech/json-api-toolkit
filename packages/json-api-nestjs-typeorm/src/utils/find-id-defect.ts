import type { EntityManager } from 'typeorm';

import { isUUID } from 'class-validator';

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
const fitsIntegerColumn = ({ connection }: EntityManager, entityClass: ClassType<object>, id: string): boolean => {
  if (!POSTGRES_FAMILY.has(connection.options.type)) {
    return true;
  }

  const propertyName = getJsonApiResourceMetadata(entityClass)?.idPropertyName ?? 'id';

  const column = connection.getMetadata(entityClass).findColumnWithPropertyName(propertyName);

  const bits = column && INTEGER_TYPE_BITS.get(connection.driver.normalizeType(column));

  return bits === undefined || BigInt.asIntN(bits, BigInt(id)) === BigInt(id);
};

/**
 * Why the key of the entity could never hold `id`, in words for whoever sent it, or `undefined` when it could. The size
 * of an integer is checked only with `manager`.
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
    if (!INTEGER_ID_PATTERN.test(id)) {
      return 'it must be an integer';
    }

    if (manager !== undefined && !fitsIntegerColumn(manager, entityClass, id)) {
      return 'it is out of range';
    }
  }

  return undefined;
};
