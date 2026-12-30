import { getMetadataStorage } from 'class-validator';

import type { ClassType } from '@elegantech/json-api-core';

import {
  findEntityColumnMetadata,
  getEntityColumnKeys,
  getEntityRelationIdsMetadata,
  getEntityRelationsMetadata,
} from './entity-introspection.js';

/**
 * Resolves a TypeORM relation `type` to its target entity class. TypeORM stores the target as a lazy thunk
 * (`@ManyToOne(() => Target)`) — calling it yields the class. If the class was passed directly, invoking it as a plain
 * function throws (a class constructor), so `type` itself is the target. String-named relations cannot be resolved
 * without a live connection and are skipped.
 */
const resolveRelationTarget = (type: unknown): ClassType<object> | undefined => {
  if (typeof type !== 'function') {
    return undefined;
  }

  try {
    const resolved = (type as () => unknown)();

    return typeof resolved === 'function' ? (resolved as ClassType<object>) : undefined;
  } catch {
    return type as ClassType<object>;
  }
};

/**
 * Maps each relation property name on an entity to its target entity class, derived from TypeORM relation metadata (no
 * live connection required). Used to validate `?include` paths and recurse into nested relations.
 *
 * @since 0.1.0
 */
export const getRelationTargetMap = (entityClass: ClassType<object>): Map<string, ClassType<object>> => {
  const map = new Map<string, ClassType<object>>();

  for (const relation of getEntityRelationsMetadata(entityClass)) {
    const target = resolveRelationTarget(relation.type);

    if (target) {
      map.set(relation.propertyName, target);
    }
  }

  return map;
};

/**
 * Maps each relation property name to its `@RelationId` FK mirror column, read from the entity's declared
 * `@RelationId('relation')` metadata — no column-name guessing. Lets the serializer hide a relation's FK column (its id
 * is exposed as relationship linkage) by reading the same declaration that exposes the FK. Function-form
 * `@RelationId((e) => e.x)` selectors can't be resolved statically and are skipped (the toolkit convention uses the
 * string form).
 *
 * @since 0.1.0
 */
export const getRelationIdMirrorMap = (entityClass: ClassType<object>): Map<string, string> => {
  const map = new Map<string, string>();

  for (const relationId of getEntityRelationIdsMetadata(entityClass)) {
    if (typeof relationId.relation === 'string') {
      map.set(relationId.relation, relationId.propertyName);
    }
  }

  return map;
};

/**
 * The property the linkage of a to-one relation is read from while the relation itself is not loaded: `<relation>Id`, a
 * `@RelationId` mirror or a column of that name. The serializer reads it and the `select` of a sparse fieldset has to
 * bring it, so both ask here.
 *
 * @since 0.7.0
 */
export const getToOneLinkageKey = (relation: string): string => `${relation}Id`;

/**
 * Validated, non-column, non-relation properties — the entity's **computed attributes** (e.g. display fields populated
 * in `@AfterLoad`). They belong to the serialized `attributes` and the sparse-fieldset surface, but carry no database
 * column: they cannot narrow the SQL select nor back `filter`/`sort`, and they document as `readOnly`.
 *
 * @since 0.1.0
 */
export const getEntityComputedAttributeKeys = (entityClass: ClassType<object>): string[] => {
  const validationKeys = getMetadataStorage()
    .getTargetValidationMetadatas(entityClass, '', false, false)
    .map((metadata) => metadata.propertyName)
    .filter((key): key is string => key !== undefined);

  const columns = new Set<string>(getEntityColumnKeys(entityClass));

  const relations = new Set(getEntityRelationsMetadata(entityClass).map((relation) => relation.propertyName));

  return [...new Set(validationKeys)].filter((key) => !columns.has(key) && !relations.has(key));
};

/**
 * Maps each column property name on an entity to its declared TypeORM column type.
 *
 * @since 0.1.0
 */
export const getColumnTypeMap = (entityClass: ClassType<object>): Map<string, unknown> => {
  const map = new Map<string, unknown>();

  for (const key of getEntityColumnKeys(entityClass)) {
    map.set(key, findEntityColumnMetadata(entityClass, key)?.options.type);
  }

  return map;
};

/**
 * True when a TypeORM column type denotes a UUID column.
 *
 * @since 0.1.0
 */
export const isUuidColumnType = (type: unknown): boolean => typeof type === 'string' && type.toLowerCase() === 'uuid';

const INTEGER_COLUMN_TYPES = new Set([
  'bigint',
  'int',
  'int2',
  'int4',
  'int64',
  'int8',
  'integer',
  'mediumint',
  'smallint',
  'tinyint',
]);

/**
 * True when a TypeORM column type denotes an integer column. `Number` counts: TypeORM records it for a column declared
 * without a type, `@PrimaryGeneratedColumn()` among them, and such a column is an integer by default.
 *
 * @since 0.2.0
 */
export const isIntegerColumnType = (type: unknown): boolean =>
  type === Number || (typeof type === 'string' && INTEGER_COLUMN_TYPES.has(type.toLowerCase()));

const DECIMAL_COLUMN_TYPES = new Set([
  'dec',
  'decimal',
  'double',
  'double precision',
  'fixed',
  'float',
  'float4',
  'float8',
  'numeric',
  'real',
]);

/**
 * True when a TypeORM column type denotes a number, an integer or not.
 *
 * @since 0.6.0
 */
export const isNumericColumnType = (type: unknown): boolean =>
  isIntegerColumnType(type) || (typeof type === 'string' && DECIMAL_COLUMN_TYPES.has(type.toLowerCase()));

/**
 * True when a TypeORM column type denotes a boolean column.
 *
 * @since 0.6.0
 */
export const isBooleanColumnType = (type: unknown): boolean =>
  type === Boolean || (typeof type === 'string' && ['bool', 'boolean'].includes(type.toLowerCase()));

const DATE_COLUMN_TYPES = new Set([
  'date',
  'datetime',
  'datetime2',
  'timestamp',
  'timestamp with time zone',
  'timestamp without time zone',
  'timestamptz',
]);

/**
 * True when a TypeORM column type denotes a date, with its time or without it.
 *
 * @since 0.6.0
 */
export const isDateColumnType = (type: unknown): boolean =>
  type === Date || (typeof type === 'string' && DATE_COLUMN_TYPES.has(type.toLowerCase()));

const TIME_COLUMN_TYPES = new Set(['time', 'time with time zone', 'time without time zone', 'timetz']);

/**
 * True when a TypeORM column type denotes a time with no date.
 *
 * @since 0.6.0
 */
export const isTimeColumnType = (type: unknown): boolean =>
  typeof type === 'string' && TIME_COLUMN_TYPES.has(type.toLowerCase());

/**
 * Property names of the entity's Postgres array columns (`array: true`).
 *
 * @since 0.1.0
 */
export const getArrayColumnSet = (entityClass: ClassType<object>): Set<string> => {
  const set = new Set<string>();

  for (const key of getEntityColumnKeys(entityClass)) {
    if (findEntityColumnMetadata(entityClass, key)?.options.array === true) {
      set.add(key);
    }
  }

  return set;
};
