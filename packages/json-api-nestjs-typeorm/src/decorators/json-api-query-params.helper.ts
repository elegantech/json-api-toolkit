import { Reflector } from '@nestjs/core';
import { ApiQuery, type ApiQueryOptions } from '@nestjs/swagger';

import type { ClassType, IJsonApiFieldAccess, ResourceClass } from '@elegantech/json-api-core';

import { MAX_INCLUDE_DEPTH } from '#/constants.js';
import { JsonApiResource, type JsonApiResourceMetadata } from '#/decorators/json-api-resource.decorator.js';
import { getEntityColumnKeys, isTypeOrmEntityClass } from '#/entity/entity-introspection.js';
import {
  getEntityComputedAttributeKeys,
  getRelationIdMirrorMap,
  getRelationTargetMap,
} from '#/entity/entity-metadata.js';
import { resolveJsonApiFieldAccess } from '#/utils/json-api-field-access.js';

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

/**
 * How deep the include paths the document lists go. `buildRelations` accepts up to `MAX_INCLUDE_DEPTH`; the list stops
 * one level short, because each level multiplies its entries by the relations of every resource it reaches.
 */
const DOCUMENTED_INCLUDE_DEPTH = 2;

/**
 * Whether every segment of a (possibly dotted) include path resolves to a readable relation — the documentation-side
 * mirror of the per-segment check `buildRelations` enforces at request time.
 *
 * Stops checking as soon as a segment's target cannot be resolved: on a non-entity resource declaring its own dotted
 * relationship paths there is no relation metadata to walk, and a path is not going to be dropped from the docs on the
 * strength of something this cannot see.
 */
const isReadableIncludePath = (rootEntity: ClassType<object>, path: string): boolean => {
  let cursor: ClassType<object> | undefined = rootEntity;

  for (const segment of path.split('.')) {
    if (!cursor) {
      return true;
    }

    if (!resolveJsonApiFieldAccess(cursor, segment).readable) {
      return false;
    }

    cursor = getRelationTargetMap(cursor).get(segment);
  }

  return true;
};

/**
 * Enumerates a resource's include paths (dot-notation) up to {@link DOCUMENTED_INCLUDE_DEPTH} levels. A path that
 * returns to a resource type it has been through is listed like any other, as `buildRelations` loads it: the `parent`
 * of a category, or `author.articles`.
 */
const collectIncludePaths = (rootEntity: ClassType<object>): string[] => {
  const paths: string[] = [];

  const walk = (entity: ClassType<object>, prefix: string, depth: number): void => {
    if (depth > DOCUMENTED_INCLUDE_DEPTH) {
      return;
    }

    for (const [relationName, target] of getRelationTargetMap(entity)) {
      const path = prefix ? `${prefix}.${relationName}` : relationName;

      paths.push(path);

      walk(target, path, depth + 1);
    }
  };

  walk(rootEntity, '', 1);

  return paths;
};

/**
 * Builds the `@ApiQuery` decorators that document a resource's JSON:API query params, derived from its
 * `@JsonApiResource` metadata (returns `[]` without it). `include` enumerates the resource's relations, `fields` its
 * columns and relationships, and `sort` its columns — the allow-lists come from the `@JsonApiResource` hints when set,
 * else the entity's TypeORM metadata. Applied by the JSON:API route decorators (`@JsonApiFetchResource{,Collection}`,
 * `@JsonApi{Create,Update,Restore}Resource`).
 *
 * Every route documents `include` + `fields`; collections additionally document `page` / `sort` / `filter` (those don't
 * apply to a member fetch).
 *
 * Each of those three reflects **its own** access axis, resolved through `resolveJsonApiFieldAccess`: `readable` for
 * the sparse fieldset, `filterable` for `filter`, `sortable` for `sort`. They are independent, so a field hidden from
 * responses stays offered as a filter and a sort target unless it declares otherwise — see
 * `IJsonApiResourceFieldOptions`.
 *
 * @since 0.1.0
 */
export const buildJsonApiQueryParamsDecorators = (
  entity: ResourceClass,
  options: { isCollection: boolean }
): MethodDecorator[] => {
  const metadata: JsonApiResourceMetadata | undefined = reflector.get(JsonApiResource, entity);

  if (!metadata) {
    return [];
  }

  const declaredRelations =
    metadata.relationships.length > 0
      ? metadata.relationships
      : isEntityResource(entity)
        ? collectIncludePaths(entity)
        : [];

  // The `include` enum must offer exactly what `buildRelations` will accept, or the
  // document advertises a 400. Filtered whatever the source, so an explicitly declared
  // relationship list is narrowed by field access the same way `fields` is below.
  const relations = declaredRelations.filter((path) => isReadableIncludePath(entity, path));

  const columns =
    metadata.fields.length > 0 ? metadata.fields : isEntityResource(entity) ? getEntityColumnKeys(entity) : [];

  // Structural exclusions from the sparse-fieldset enum — nothing to do with field
  // access: the `id` (always returned, never opt-in) and the `@RelationId` FK mirror
  // columns (surfaced as relationship linkage, never as attributes). They stay
  // filterable and sortable.
  const structuralNonAttributes = new Set<string>([
    metadata.idPropertyName,
    ...(isEntityResource(entity) ? getRelationIdMirrorMap(entity).values() : []),
  ]);

  // Computed attributes (validated non-column properties, e.g. `@AfterLoad`
  // display fields) are sparse-selectable like any attribute — but they are
  // NOT sortable or filterable (nothing to order or match in SQL), so they only
  // join the `fields` enum below.
  const computedAttributes = isEntityResource(entity) ? getEntityComputedAttributeKeys(entity) : [];

  // One axis per enum, resolved from the same declaration — `readable` for the
  // sparse fieldset, `filterable` for `filter`, `sortable` for `sort`. The axes are
  // independent: a field hidden from responses is still offered as a filter and a
  // sort unless it declares `filterable: false` / `sortable: false` too.
  const access = (property: string): IJsonApiFieldAccess => resolveJsonApiFieldAccess(entity, property);

  // A relationship is a field too. The ones offered are those the serializer publishes: the readable relations whose
  // target is a resource.
  const relationshipFields = isEntityResource(entity)
    ? [...getRelationTargetMap(entity)]
        .filter(
          ([relation, target]) => reflector.get(JsonApiResource, target) !== undefined && access(relation).readable
        )
        .map(([relation]) => relation)
    : [];

  const fieldNames = [
    ...new Set([
      ...columns.filter((column) => !structuralNonAttributes.has(column) && access(column).readable),
      ...computedAttributes.filter((attribute) => access(attribute).readable),
      ...relationshipFields,
    ]),
  ];

  const decorators: MethodDecorator[] = [
    ApiQuery(
      csvParam(
        'include',
        relations,
        'Relations to include in the top-level `included` document (comma-separated; nested via dot-notation, ' +
          `up to ${MAX_INCLUDE_DEPTH} relationships). An unknown relation or a longer path is rejected with 400.`,
        relations[0] ?? 'relation'
      )
    ),
    ApiQuery(
      csvParam(
        `fields[${metadata.resourceType}]`,
        fieldNames,
        `Sparse fieldset: attributes and relationships to return for \`${metadata.resourceType}\` (comma-separated; \`id\` is always included).`,
        'name,createdAt'
      )
    ),
  ];

  if (options.isCollection) {
    const filterColumns = columns.filter((column) => access(column).filterable);

    const sortValues = columns.flatMap((column) => (access(column).sortable ? [column, `-${column}`] : []));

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
        // `filter` has no enum form — its keys are relation paths, `or` groups and
        // per-operator objects — so the `filterable` axis is documented in prose
        // instead. The enforcement is not in the document: the query layer answers 400
        // for a field this list omits.
        description:
          'JSON:API filter, e.g. `filter[name]=foo`, `filter[age][gte]=18`, `filter[author.name][ilike]=jane`, ' +
          '`filter[or][0][name]=foo&filter[or][1][name]=bar`. ' +
          'Operators: eq, ne, gt, gte, lt, lte, like, ilike, in, between, isnull.' +
          (filterColumns.length > 0
            ? ` Filterable fields: ${filterColumns.join(', ')} (plus fields of included relations, via dot-notation). Any other field is rejected with 400.`
            : ''),
      })
    );
  }

  return decorators;
};
