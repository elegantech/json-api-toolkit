import type { EntityManager } from 'typeorm';

import type { ClassType } from '@elegantech/json-api-core';

/**
 * The databases that abort a statement over a number its column cannot hold, and where the type of the column tells its
 * size. Elsewhere it does not: MySQL has unsigned columns and SQLite stores 64 bits whatever the type says.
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
 * The names of the 32-bit decimal type, by the same drivers.
 */
const SINGLE_PRECISION_TYPES: ReadonlySet<string> = new Set(['float4', 'real']);

/**
 * Whether the column behind `propertyName` can hold the number `value` spells: an integer in digits for an integer
 * column, and any number for the rest. The driver decides the type, because the decorator may leave it out:
 * `@PrimaryGeneratedColumn()` is 32 bits in PostgreSQL and 64 in CockroachDB.
 *
 * @internal
 */
export const fitsNumberColumn = (
  { connection }: EntityManager,
  entityClass: ClassType<object>,
  propertyName: string,
  value: string
): boolean => {
  if (!POSTGRES_FAMILY.has(connection.options.type)) {
    return true;
  }

  const column = connection.getMetadata(entityClass).findColumnWithPropertyName(propertyName);

  if (column === undefined) {
    return true;
  }

  const type = connection.driver.normalizeType(column);

  if (SINGLE_PRECISION_TYPES.has(type)) {
    const rounded = Math.fround(Number(value));

    // One too small becomes a zero, which PostgreSQL refuses as well.
    return Number.isFinite(rounded) && (rounded !== 0 || Number(value) === 0);
  }

  const bits = INTEGER_TYPE_BITS.get(type);

  return bits === undefined || BigInt.asIntN(bits, BigInt(value)) === BigInt(value);
};
