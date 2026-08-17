import { Reflector } from '@nestjs/core';
import { ApiQuery, type ApiQueryOptions } from '@nestjs/swagger';

import type { ClassType, ResourceClass } from '@elegantech/json-api-core';

import { JsonApiResource, type JsonApiResourceMetadata } from '#/decorators/json-api-resource.decorator.js';
import { getEntityColumnKeys, isTypeOrmEntityClass } from '#/entity/entity-introspection.js';
import {
  getEntityComputedAttributeKeys,
  getRelationIdMirrorMap,
  getRelationTargetMap,
} from '#/entity/entity-metadata.js';

const reflector = new Reflector();

/**
 * True when the resource class carries TypeORM entity metadata (column / relation introspection applies).
 */
const isEntityResource = (resource: ResourceClass): boolean => isTypeOrmEntityClass(resource);

/**
 * A comma-separated query param. When the allowed `values` are known it is documented as an enum (a multi-select
 * serialized as CSV via `style: form` + `explode: false`); otherwise it falls back to a free-form string.
 */
const csvParam = (name: string, values: string[], description: string, example: string): ApiQueryOptions =>
  values.length > 0
    ? { name, required: false, isArray: true, enum: values, style: 'form', explode: false, description }
    : { name, required: false, schema: { type: 'string' }, example, description };

const MAX_INCLUDE_DEPTH = 2;

/**
 * Enumerates a resource's include paths (dot-notation) up to {@link MAX_INCLUDE_DEPTH} levels, skipping any path that
 * loops back to an entity already in the chain — so a back-reference such as `sessions.user` (returning to the root
 * resource) is neither listed nor traversed.
 */
const collectIncludePaths = (rootEntity: ClassType<object>): string[] => {
  const paths: string[] = [];

  const walk = (entity: ClassType<object>, prefix: string, visited: Set<ClassType<object>>, depth: number): void => {
    if (depth > MAX_INCLUDE_DEPTH) {
      return;
    }

    for (const [relationName, target] of getRelationTargetMap(entity)) {
      if (visited.has(target)) {
        continue;
      }

      const path = prefix ? `${prefix}.${relationName}` : relationName;

      paths.push(path);

      walk(target, path, new Set([...visited, target]), depth + 1);
    }
  };

  walk(rootEntity, '', new Set([rootEntity]), 1);

  return paths;
};

/**
 * Builds the `@ApiQuery` decorators that document a resource's JSON:API query params, derived from its
 * `@JsonApiResource` metadata (returns `[]` without it). `include` enumerates the resource's relations and `fields` /
 * `sort` its columns — the allow-lists come from the `@JsonApiResource` hints when set, else the entity's TypeORM
 * metadata. Applied by the JSON:API route decorators (`@JsonApiFetchResource{,Collection}`,
 * `@JsonApi{Create,Update,Restore}Resource`).
 *
 * Every route documents `include` + `fields`; collections additionally document `page` / `sort` / `filter` (those don't
 * apply to a member fetch).
 */
export const buildJsonApiQueryParamsDecorators = (
  entity: ResourceClass,
  options: { isCollection: boolean }
): MethodDecorator[] => {
  const metadata: JsonApiResourceMetadata | undefined = reflector.get(JsonApiResource, entity);

  if (!metadata) {
    return [];
  }

  const relations =
    metadata.relationships.length > 0
      ? metadata.relationships
      : isEntityResource(entity)
        ? collectIncludePaths(entity)
        : [];

  const columns =
    metadata.fields.length > 0 ? metadata.fields : isEntityResource(entity) ? getEntityColumnKeys(entity) : [];

  // Columns never returned in `attributes` aren't opt-in sparse fields, so they stay
  // out of the `fields` enum: the `id` (always returned), the `@RelationId` FK mirror
  // columns (surfaced as relationship linkage), and any `fieldsExclude` column. They
  // remain valid as sort fields.
  const hiddenColumns = new Set<string>([
    metadata.idPropertyName,
    ...(metadata.fieldsExclude ?? []),
    ...(isEntityResource(entity) ? getRelationIdMirrorMap(entity).values() : []),
  ]);

  // Computed attributes (validated non-column properties, e.g. `@AfterLoad`
  // display fields) are sparse-selectable like any attribute — but they are
  // NOT sortable (nothing to order by in SQL), so they only join the `fields`
  // enum below.
  const computedAttributes = isEntityResource(entity) ? getEntityComputedAttributeKeys(entity) : [];

  const fieldColumns = [...columns.filter((column) => !hiddenColumns.has(column)), ...computedAttributes];

  const decorators: MethodDecorator[] = [
    ApiQuery(
      csvParam(
        'include',
        relations,
        'Relations to include in the top-level `included` document (comma-separated; nested via dot-notation). ' +
          'An unknown relation is rejected with 400.',
        relations[0] ?? 'relation'
      )
    ),
    ApiQuery(
      csvParam(
        `fields[${metadata.resourceType}]`,
        fieldColumns,
        `Sparse fieldset: attributes to return for \`${metadata.resourceType}\` (comma-separated; \`id\` is always included).`,
        'name,createdAt'
      )
    ),
  ];

  if (options.isCollection) {
    const sortValues = columns.flatMap((column) => [column, `-${column}`]);

    decorators.push(
      ApiQuery({
        name: 'page[number]',
        required: false,
        schema: { type: 'integer', minimum: 1, default: 1 },
        description: 'Page number (1-based).',
      }),
      ApiQuery({
        name: 'page[size]',
        required: false,
        schema: { type: 'integer', minimum: 1 },
        description: 'Items per page.',
      }),
      ApiQuery(
        csvParam(
          'sort',
          sortValues,
          'Sort fields (comma-separated); prefix with `-` for descending.',
          '-createdAt,name'
        )
      ),
      ApiQuery({
        name: 'filter',
        required: false,
        style: 'deepObject',
        explode: true,
        schema: { type: 'object', additionalProperties: true },
        description:
          'JSON:API filter, e.g. `filter[name]=foo`, `filter[age][$gte]=18`, `filter[$or][0][...]`. ' +
          'Operators: $eq, $ne, $gt, $gte, $lt, $lte, $like, $ilike, $in, $between, $isnull.',
      })
    );
  }

  return decorators;
};
