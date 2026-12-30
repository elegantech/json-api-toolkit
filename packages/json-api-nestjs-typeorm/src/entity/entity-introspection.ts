import type { ColumnMetadataArgs } from 'typeorm/metadata-args/ColumnMetadataArgs.js';
import type { RelationIdMetadataArgs } from 'typeorm/metadata-args/RelationIdMetadataArgs.js';
import type { RelationMetadataArgs } from 'typeorm/metadata-args/RelationMetadataArgs.js';

import { getMetadataArgsStorage } from 'typeorm';

import type { ClassType, ResourceClass } from '@elegantech/json-api-core';

/**
 * Standalone TypeORM metadata introspection over `getMetadataArgsStorage()`.
 *
 * No live connection and — deliberately — **no base class** is required: any class registered with TypeORM decorators
 * (`@Entity`, `@Column`, `@ManyToOne`, …) can be introspected by passing the class itself. Consumers that want
 * ergonomic statics (`User.getColumnKeys()`) can build their own base class delegating to these helpers; this package
 * never requires it.
 */

/**
 * Walks the prototype chain of `entity` and returns every class in it (exclusive of `Function.prototype`). Used by
 * metadata lookups so an inherited `@Column` declared on a parent class is still discovered by
 * `getMetadataArgsStorage()` filters.
 *
 * @since 0.1.0
 */
export const entityHierarchy = (entity: ClassType<object>): Set<ClassType<object>> => {
  const hierarchy = new Set<ClassType<object>>([entity]);

  let current: unknown = Object.getPrototypeOf(entity);

  while (typeof current === 'function' && current !== Function.prototype) {
    hierarchy.add(current as ClassType<object>);

    current = Object.getPrototypeOf(current);
  }

  return hierarchy;
};

/**
 * Property names of every `@Column` declared on `entity` or any of its ancestors. Deduplicated. Order matches the
 * declaration order TypeORM recorded in its metadata args storage.
 *
 * @since 0.1.0
 */
export const getEntityColumnKeys = <TEntity extends object>(
  entity: ClassType<TEntity>
): Array<Extract<keyof TEntity, string>> => {
  const hierarchy = entityHierarchy(entity);

  const propertyNames = getMetadataArgsStorage()
    .columns.filter(
      (column) => typeof column.target === 'function' && hierarchy.has(column.target as ClassType<object>)
    )
    .map((column) => column.propertyName);

  return [...new Set(propertyNames)] as Array<Extract<keyof TEntity, string>>;
};

/**
 * Raw `RelationMetadataArgs[]` for every relation declared on `entity` or its ancestors. Use this when you need access
 * to relation flags (`relationType`, `options.eager`, `options.cascade`, …).
 *
 * @since 0.1.0
 */
export const getEntityRelationsMetadata = (entity: ClassType<object>): RelationMetadataArgs[] => {
  const hierarchy = entityHierarchy(entity);

  return getMetadataArgsStorage().relations.filter(
    (relation) => typeof relation.target === 'function' && hierarchy.has(relation.target as ClassType<object>)
  );
};

/**
 * Just the property names of every relation declared on `entity` or its ancestors. Equivalent to
 * `getEntityRelationsMetadata(Entity).map((r) => r.propertyName)`.
 *
 * @since 0.1.0
 */
export const getEntityRelationKeys = <TEntity extends object>(
  entity: ClassType<TEntity>
): Array<Extract<keyof TEntity, string>> => {
  return getEntityRelationsMetadata(entity).map((relation) => relation.propertyName as Extract<keyof TEntity, string>);
};

/**
 * Raw `RelationIdMetadataArgs[]` for every `@RelationId` declared on `entity` or its ancestors. Each entry links a
 * mirror column (`propertyName`, e.g. `userId`) to the relation it mirrors (`relation`, e.g. `'user'`), so the FK id
 * can be read without loading the related row. Use it to map a relation to its declared FK column without guessing the
 * column name.
 *
 * @since 0.1.0
 */
export const getEntityRelationIdsMetadata = (entity: ClassType<object>): RelationIdMetadataArgs[] => {
  const hierarchy = entityHierarchy(entity);

  return getMetadataArgsStorage().relationIds.filter(
    (relationId) => typeof relationId.target === 'function' && hierarchy.has(relationId.target as ClassType<object>)
  );
};

/**
 * Lookup of a single column's metadata args by property name. Returns `undefined` when the column is not declared on
 * `entity` or any ancestor.
 *
 * Accepts a loose `string` for `propertyName` because some callsites (e.g. the JSON:API DTO factory) iterate over
 * attribute names sourced from user-supplied options.
 *
 * @since 0.1.0
 */
export const findEntityColumnMetadata = (
  entity: ClassType<object>,
  propertyName: string
): ColumnMetadataArgs | undefined => {
  const hierarchy = entityHierarchy(entity);

  return getMetadataArgsStorage().columns.find(
    (column) =>
      typeof column.target === 'function' &&
      hierarchy.has(column.target as ClassType<object>) &&
      column.propertyName === propertyName
  );
};

/**
 * True when TypeORM's metadata storage knows `candidate` (or an ancestor) as an entity — i.e. the class carries
 * `@Entity` / `@Column` metadata.
 *
 * This is the discriminator that separates persisted resources from plain resource classes (health checks, computed
 * resources): the latter document a self-described RPC envelope and serialize without relationships. It replaces any
 * inheritance-based check — no base class is required.
 *
 * @since 0.1.0
 */
export const isTypeOrmEntityClass = (candidate: ResourceClass): boolean => {
  const hierarchy = entityHierarchy(candidate);

  const storage = getMetadataArgsStorage();

  return (
    storage.tables.some(
      (table) => typeof table.target === 'function' && hierarchy.has(table.target as ClassType<object>)
    ) ||
    storage.columns.some(
      (column) => typeof column.target === 'function' && hierarchy.has(column.target as ClassType<object>)
    )
  );
};
