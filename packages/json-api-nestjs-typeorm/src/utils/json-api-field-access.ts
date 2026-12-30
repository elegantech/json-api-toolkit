import type { ClassType, IJsonApiFieldAccess, IJsonApiResourceFieldOptions } from '@elegantech/json-api-core';

import { getJsonApiResourceFieldOptions } from '#/decorators/json-api-resource-field.decorator.js';
import { findEntityColumnMetadata, isTypeOrmEntityClass } from '#/entity/entity-introspection.js';

import { getJsonApiResourceMetadata } from './json-api-resource-type.js';

/**
 * Column modes whose value TypeORM maintains itself — `@CreateDateColumn`, `@UpdateDateColumn`, `@DeleteDateColumn` and
 * `@VersionColumn`. A client can never write any of them.
 *
 * The single place the package answers "may this be written?": the DTO factory used to keep a second copy of this list
 * and now asks this resolver, so a new managed mode is declared once. What stays there is `isManagedDateColumnMode`,
 * which answers the unrelated question of whether a column documents as a `date-time` string.
 */
const ORM_MANAGED_COLUMN_MODES: ReadonlySet<string> = new Set(['createDate', 'updateDate', 'deleteDate', 'version']);

/**
 * What TypeORM already knows about a property's writability, expressed in the same restrictive vocabulary consumers
 * declare with `@JsonApiResourceField` — which is why auto-detection needs no separate merge rule.
 *
 * `@Column({ update: false })` maps to `readOnly: 'onUpdate'` rather than `readOnly: true`: TypeORM documents it as
 * "you'll be able to write this value only when you first insert the object", i.e. immutability, not unwritability.
 *
 * Only columns are inspected. A property with no column metadata gets no ORM-derived restriction — on an entity class
 * that covers relations (writable through the relationships object) as well as computed attributes, and this resolver
 * cannot tell the two apart from the property name alone.
 */
const detectColumnFieldOptions = (
  entityClass: ClassType<object>,
  property: string
): IJsonApiResourceFieldOptions | undefined => {
  const columnArgs = findEntityColumnMetadata(entityClass, property);

  if (!columnArgs) {
    return undefined;
  }

  if (ORM_MANAGED_COLUMN_MODES.has(columnArgs.mode)) {
    return { readOnly: true };
  }

  if (columnArgs.options.update === false) {
    return { readOnly: 'onUpdate' };
  }

  return undefined;
};

/**
 * Narrows an access set by one declaration. Every member of {@link IJsonApiResourceFieldOptions} can only take a
 * permission away, never grant one back, so applying declarations in any order yields the same result.
 *
 * The three axes are applied independently: `hidden` says nothing about the query surface, and `filterable` /
 * `sortable` say nothing about the response — which is what makes `{ hidden: true }` alone a projection statement
 * rather than a secrecy one.
 */
const applyFieldOptions = (
  access: IJsonApiFieldAccess,
  options: IJsonApiResourceFieldOptions
): IJsonApiFieldAccess => ({
  readable: access.readable && options.hidden !== true,
  creatable: access.creatable && options.readOnly !== true,
  updatable: access.updatable && options.readOnly === undefined,
  filterable: access.filterable && options.filterable !== false,
  sortable: access.sortable && options.sortable !== false,
});

/**
 * Resolves the effective access of a single resource field, combining every source that can restrict it:
 *
 * 1. The explicit `@JsonApiResourceField` declaration on the property (inherited declarations included).
 * 2. TypeORM auto-detection, for entity classes only: ORM-managed column modes are never writable, and a column declared
 *    non-updatable is settable on create then immutable.
 * 3. The resource-level `fieldsExclude` on `@JsonApiResource` — the resource-wide equivalent of `hidden`, kept working
 *    alongside the newer, colocated declaration. It narrows `readable` and **nothing else**: it has always meant "not
 *    serialized", consumers filter on excluded columns on purpose (a jsonb locale map searched with the
 *    `$valueInAnyKey*` operators while only its resolved text ships), and widening it to the query axes would break
 *    them silently.
 *
 * The query axes (`filterable`, `sortable`) have no ORM auto-detection: nothing in a column's metadata says whether a
 * client may search or order by it, so they are declaration-only.
 *
 * Everything defaults to permitted and every source is restrictive, so the sources simply combine: an explicit `hidden`
 * on an auto-detected managed column resolves to an unreadable, unwritable — but still filterable and sortable — field.
 * That is also why no precedence rule and no widening check are needed: a declaration more permissive than the ORM is
 * not expressible.
 *
 * @since 0.1.0
 */
export const resolveJsonApiFieldAccess = (entityClass: ClassType<object>, property: string): IJsonApiFieldAccess => {
  let access: IJsonApiFieldAccess = {
    readable: true,
    creatable: true,
    updatable: true,
    filterable: true,
    sortable: true,
  };

  const detected = isTypeOrmEntityClass(entityClass) ? detectColumnFieldOptions(entityClass, property) : undefined;

  if (detected) {
    access = applyFieldOptions(access, detected);
  }

  const declared = getJsonApiResourceFieldOptions(entityClass, property);

  if (declared) {
    access = applyFieldOptions(access, declared);
  }

  if (getJsonApiResourceMetadata(entityClass)?.fieldsExclude.includes(property)) {
    access = { ...access, readable: false };
  }

  return access;
};
