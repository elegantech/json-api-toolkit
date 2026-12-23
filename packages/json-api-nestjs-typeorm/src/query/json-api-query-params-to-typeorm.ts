import { HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import {
  ArrayContains,
  ArrayOverlap,
  Between,
  type FindManyOptions,
  type FindOneOptions,
  type FindOptionsOrder,
  type FindOptionsRelations,
  type FindOptionsSelect,
  type FindOptionsWhere,
  ILike,
  In,
  IsNull,
  LessThan,
  LessThanOrEqual,
  Like,
  MoreThan,
  MoreThanOrEqual,
  Not,
  Raw,
} from 'typeorm';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';
import {
  type FilterOp,
  isOperatorObject,
  isPlainObject,
  type JsonApiFieldsDto,
  type JsonApiQueryParamsDto,
  type JsonApiSingleQueryParamsDto,
} from '#/dto/json-api-query-params.dto.js';
import { getEntityColumnKeys } from '#/entity/entity-introspection.js';
import {
  getArrayColumnSet,
  getColumnTypeMap,
  getRelationTargetMap,
  isUuidColumnType,
} from '#/entity/entity-metadata.js';
import { JsonApiHttpException } from '#/errors/json-api-http.exception.js';
import { resolveJsonApiFieldAccess } from '#/utils/json-api-field-access.js';
import {
  type ClassType,
  DEFAULT_PAGE_SIZE,
  formatFilterParameter,
  type IJsonApiError,
} from '@elegantech/json-api-core';

import { andColumnConditions } from './and-column-conditions.js';

const reflector = new Reflector();

type Primitive = string | number | boolean | null;

/**
 * Coerces a raw query-string token to its primitive type (`null`/boolean/number/string).
 */
const toTyped = (value: string): Primitive => {
  if (value === 'null') {
    return null;
  }

  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  const numeric = Number(value);

  return Number.isFinite(numeric) && value.trim() !== '' ? numeric : value;
};

/**
 * Normalises a `$in` / `$between` value (comma string or array) to a string array.
 */
const ensureArray = (raw: unknown): string[] => {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string');
  }

  if (typeof raw !== 'string') {
    return [];
  }

  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};

/**
 * Maps each filter operator to its TypeORM `FindOperator`. Values flow in as `unknown` (query-string origin); TypeORM's
 * operator helpers accept them generically, so no per-value cast is needed.
 */
const opMap: Record<FilterOp, (value: unknown) => unknown> = {
  $eq: (value) => value,
  $ne: (value) => Not(value),
  $gt: (value) => MoreThan(value),
  $gte: (value) => MoreThanOrEqual(value),
  $lt: (value) => LessThan(value),
  $lte: (value) => LessThanOrEqual(value),
  $like: (value) => Like(String(value).includes('%') ? String(value) : `%${String(value)}%`),
  $ilike: (value) => ILike(String(value).includes('%') ? String(value) : `%${String(value)}%`),
  // The `$valueInAnyKey*` operators search any value of a JSONB dictionary column (Postgres only).
  $valueInAnyKeyEq: (value) =>
    Raw((alias) => `EXISTS (SELECT 1 FROM jsonb_each_text(${alias}) AS kv WHERE kv.value = :q)`, { q: String(value) }),
  $valueInAnyKeyLike: (value) => {
    const pattern = String(value).includes('%') ? String(value) : `%${String(value)}%`;

    return Raw((alias) => `EXISTS (SELECT 1 FROM jsonb_each_text(${alias}) AS kv WHERE kv.value LIKE :q)`, {
      q: pattern,
    });
  },
  $valueInAnyKeyIlike: (value) => {
    const pattern = String(value).includes('%') ? String(value) : `%${String(value)}%`;

    return Raw((alias) => `EXISTS (SELECT 1 FROM jsonb_each_text(${alias}) AS kv WHERE kv.value ILIKE :q)`, {
      q: pattern,
    });
  },
  // Postgres array-column operators: containment (`@>`) and overlap (`&&`).
  $arrayContains: (value) => ArrayContains(ensureArray(value).map((token) => toTyped(token))),
  $arrayOverlap: (value) => ArrayOverlap(ensureArray(value).map((token) => toTyped(token))),
  $in: (value) => In(ensureArray(value).map((token) => toTyped(token))),
  $between: (value) => {
    const parts = ensureArray(value).map((token) => toTyped(token));

    const [first, second] = parts.length >= 2 ? parts : [parts[0] ?? null, parts[0] ?? null];

    return Between(first, second);
  },
  $isnull: (value) => (value === true || value === 'true' || value === '1' ? IsNull() : Not(IsNull())),
};

/**
 * Assigns `value` at the nested `path` of `target`, creating intermediate objects.
 */
const setDeep = (target: Record<string, unknown>, path: string[], value: unknown): void => {
  let cursor = target;

  for (let index = 0; index < path.length; index++) {
    const key = path[index];

    if (index === path.length - 1) {
      cursor[key] = value;

      continue;
    }

    if (!isPlainObject(cursor[key])) {
      cursor[key] = {};
    }

    cursor = cursor[key] as Record<string, unknown>;
  }
};

/**
 * Adds a column `condition` at the nested `path` of a `where` object. A path that already holds one keeps it: a row has
 * to meet both, because every condition the client sends is part of the filter. That happens with several operators on
 * one field (`filter[age][gte]=18&filter[age][lte]=65`) and, in a filter built in code, with one field spelled both
 * nested and dotted (`author: { name }` next to `'author.name'`).
 */
const addCondition = (target: Record<string, unknown>, path: string[], condition: unknown): void => {
  let cursor = target;

  for (const [index, key] of path.entries()) {
    if (index === path.length - 1) {
      cursor[key] = Object.hasOwn(cursor, key) ? andColumnConditions(cursor[key], condition) : condition;

      return;
    }

    if (!isPlainObject(cursor[key])) {
      cursor[key] = {};
    }

    cursor = cursor[key] as Record<string, unknown>;
  }
};

/**
 * Expands a single filter node into `target`: primitive → equality, `$`-leaf → operator, else recurse. Conditions that
 * land on the same field are AND-ed ({@link addCondition}).
 */
const expandNode = (target: Record<string, unknown>, path: string[], node: unknown): void => {
  if (!isPlainObject(node)) {
    addCondition(target, path, toTyped(String(node)));

    return;
  }

  if (isOperatorObject(node)) {
    for (const [operatorKey, raw] of Object.entries(node)) {
      const operator = operatorKey as FilterOp;

      const parsed =
        operator === '$in' ||
        operator === '$between' ||
        operator === '$isnull' ||
        operator === '$arrayContains' ||
        operator === '$arrayOverlap'
          ? raw
          : toTyped(String(raw));

      addCondition(target, path, opMap[operator](parsed));
    }

    return;
  }

  for (const [key, value] of Object.entries(node)) {
    if (key === '$or' || key.startsWith('$')) {
      continue;
    }

    expandNode(target, [...path, key], value);
  }
};

const invalidUuidError = (path: string[], operator: string | undefined, value: unknown): IJsonApiError => ({
  status: '422',
  code: 'isUuid',
  title: 'Validation failed',
  detail: 'Invalid UUID in filter parameter.',
  source: { parameter: formatFilterParameter(path, operator) },
  meta: { value },
});

const collectUuidErrors = (rawValue: unknown, path: string[], isUuidColumn: boolean, errors: IJsonApiError[]): void => {
  if (!isUuidColumn) {
    return;
  }

  if (!isPlainObject(rawValue) || !isOperatorObject(rawValue)) {
    if (rawValue === null || rawValue === undefined) {
      return;
    }

    if (typeof rawValue !== 'string' || !isUUID(rawValue)) {
      errors.push(invalidUuidError(path, undefined, rawValue));
    }

    return;
  }

  for (const [operator, value] of Object.entries(rawValue)) {
    if (operator === '$isnull') {
      continue;
    }

    const candidates =
      operator === '$in' || operator === '$between' || operator === '$arrayContains' || operator === '$arrayOverlap'
        ? ensureArray(value)
        : [value];

    for (const candidate of candidates) {
      if (candidate === null || candidate === undefined) {
        continue;
      }

      if (typeof candidate !== 'string' || !isUUID(candidate)) {
        errors.push(invalidUuidError(path, operator, candidate));
      }
    }
  }
};

/**
 * Walks the filter tree (including nested relations and `$or` groups) and collects errors for malformed UUID values, so
 * invalid input becomes a 422 instead of a Postgres `22P02` 500 at query time.
 */
const validateFilterUuidValues = (
  node: unknown,
  entityClass: ClassType<object>,
  path: string[],
  errors: IJsonApiError[]
): void => {
  if (!isPlainObject(node)) {
    return;
  }

  const columnTypes = getColumnTypeMap(entityClass);

  const relations = getRelationTargetMap(entityClass);

  for (const [key, value] of Object.entries(node)) {
    if (key === '$or') {
      const groups = Array.isArray(value) ? value : isPlainObject(value) ? Object.values(value) : [];

      for (const group of groups) {
        validateFilterUuidValues(group, entityClass, path, errors);
      }

      continue;
    }

    if (key.startsWith('$')) {
      continue;
    }

    const relationTarget = relations.get(key);

    if (relationTarget && isPlainObject(value) && !isOperatorObject(value)) {
      validateFilterUuidValues(value, relationTarget, [...path, key], errors);

      continue;
    }

    collectUuidErrors(value, [...path, key], isUuidColumnType(columnTypes.get(key)), errors);
  }
};

type FieldPathResolution =
  | { kind: 'column'; type: unknown; isArray: boolean; propertyName: string }
  | { kind: 'relation'; target: ClassType<object>; propertyName: string }
  | { kind: 'unknown'; badSegment: string; depth: number }
  | { kind: 'refused'; badSegment: string; depth: number };

/**
 * The query axis a path is walked for. Both are checked **per segment**, not only on the leaf: a relation declared
 * `filterable: false` must not be a way around itself — `filter[credentials.id]` would otherwise reach through a
 * relation the resource refuses to expose to the query surface. Checking every segment also means the refusal is
 * reported where it happens, at the exact segment, like an unknown segment already is.
 */
type QueryAxis = 'filterable' | 'sortable';

/**
 * Resolve a (possibly dotted) filter/sort path to a column type, a relation target, unknown — or, when an `axis` is
 * given, refused: the segment exists but the resource does not expose it to that axis.
 *
 * `refused` and `unknown` are deliberately the same answer to the caller (a 400 naming the segment): "not a filterable
 * field of this resource" is exactly what both mean to a client, and telling them apart would disclose the existence of
 * a field the resource declined to expose.
 */
const resolveFieldPath = (
  entityClass: ClassType<object>,
  segments: string[],
  axis?: QueryAxis
): FieldPathResolution => {
  let cursor = entityClass;

  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];

    const columnTypes = getColumnTypeMap(cursor);

    const relations = getRelationTargetMap(cursor);

    const exists = columnTypes.has(segment) || relations.has(segment);

    if (exists && axis && !resolveJsonApiFieldAccess(cursor, segment)[axis]) {
      return { kind: 'refused', badSegment: segment, depth: index };
    }

    if (index === segments.length - 1) {
      if (columnTypes.has(segment)) {
        return {
          kind: 'column',
          type: columnTypes.get(segment),
          isArray: getArrayColumnSet(cursor).has(segment),
          propertyName: segment,
        };
      }

      const target = relations.get(segment);

      return target
        ? { kind: 'relation', target, propertyName: segment }
        : { kind: 'unknown', badSegment: segment, depth: index };
    }

    const target = relations.get(segment);

    if (!target) {
      return { kind: 'unknown', badSegment: segment, depth: index };
    }

    cursor = target;
  }

  return { kind: 'unknown', badSegment: segments[0] ?? '', depth: 0 };
};

const JSONB_ONLY_OPERATORS = new Set<string>(['$valueInAnyKeyEq', '$valueInAnyKeyLike', '$valueInAnyKeyIlike']);

// LIKE / comparison / BETWEEN have no jsonb form, so they error at the database
// when applied to a jsonb column. Equality, IN and IS NULL do work on jsonb.
const OPERATORS_INVALID_ON_JSONB = new Set<string>(['$like', '$ilike', '$gt', '$gte', '$lt', '$lte', '$between']);

// `@>` / `&&` only exist for Postgres array columns (`array: true`).
const ARRAY_ONLY_OPERATORS = new Set<string>(['$arrayContains', '$arrayOverlap']);

const isJsonbColumnType = (type: unknown): boolean => typeof type === 'string' && type.toLowerCase() === 'jsonb';

const unknownFieldError = (path: string[], segment: string, target: 'filter' | 'sort'): IJsonApiError => ({
  status: '400',
  code: 'badRequest',
  title: target === 'sort' ? 'Invalid sort' : 'Invalid filter',
  detail: `"${segment}" is not a ${target === 'sort' ? 'sortable' : 'filterable'} field of this resource.`,
  source: { parameter: target === 'sort' ? 'sort' : formatFilterParameter(path) },
});

/**
 * A relation has no value of its own: it is always filtered through the fields of the related resource
 * (`filter[author.id]=…`). A scalar or an operator placed directly on it (`filter[author]=…`, `filter[author][in]=…`)
 * describes nothing about the resource — and reached TypeORM, which walks the string as if it were an object of
 * properties and answered a 500.
 */
const relationShapeError = (path: string[], segment: string): IJsonApiError => ({
  status: '400',
  code: 'badRequest',
  title: 'Invalid filter',
  detail:
    `"${segment}" is a relation of this resource: filter it through a field of the related resource ` +
    `(e.g. ${formatFilterParameter([...path, 'id'])}=…), not with a value or an operator of its own.`,
  source: { parameter: formatFilterParameter(path) },
});

/**
 * The mirror of {@link relationShapeError}: a column does have a value of its own, but no fields inside it to nest
 * into. An object that is not a group of operators — a client that encoded the `$` twice, so the operator arrived as
 * `%2524between` and decoded once into the literal key `%24between`, or an operator misspelled without its `$` — used
 * to reach the `where` whole, and the database received it serialized as a parameter: `invalid input syntax for type
 * …`, a 500 that tells the caller nothing.
 *
 * Jsonb columns fall under the rule too: a nested object there used to compare the whole document and quietly return
 * nothing. The supported way to search inside jsonb is the `$valueInAnyKey*` operators.
 *
 * The unrecognised keys go in the detail deliberately — they are the parameter the client itself sent, and seeing them
 * spelled out is what turns the failure into something diagnosable without reading our logs.
 */
const columnShapeError = (path: string[], segment: string, keys: string[]): IJsonApiError => ({
  status: '400',
  code: 'badRequest',
  title: 'Invalid filter',
  detail:
    `"${segment}" is a field of this resource: filter it with a value (${formatFilterParameter(path)}=…) or with a ` +
    `known operator (e.g. ${formatFilterParameter(path, '$eq')}=…), not with a nested object. ` +
    `Unrecognised ${keys.length === 1 ? 'key' : 'keys'}: ${keys.map((key) => `"${key}"`).join(', ')}.`,
  source: { parameter: formatFilterParameter(path) },
});

const operatorTypeError = (path: string[], operator: string, detail: string): IJsonApiError => ({
  status: '422',
  code: 'IsJsonApiFilter',
  title: 'Validation failed',
  detail,
  source: { parameter: formatFilterParameter(path, operator) },
});

/**
 * Walks the filter tree validating (1) every field / relation path exists on the resource **and is `filterable`** —
 * else a 400, mirroring `?include` —, (2) a relation carries a nested object of the related resource's fields, never a
 * value or an operator of its own — else a 400 too —, (3) a column carries a value or a group of known operators, never
 * a nested object — else a 400 as well — and (4) each operator suits its column type — else a 422 (`$valueInAnyKey*`
 * needs a jsonb column; LIKE / comparison operators cannot apply to one). Without this an unknown field or a scalar on
 * a relation hit TypeORM as an `EntityPropertyNotFoundError` 500, an object on a column reached the database serialized
 * as a parameter, and a jsonb/operator mismatch failed there too. The 400 (shape) and 422 (operator/type) errors are
 * collected separately so the caller throws the right status.
 *
 * Rules (2) and (3) together make the dialect total: every filter value is a scalar, a group of known operators, or an
 * error — nothing reaches the database whose meaning could not be stated here.
 *
 * A field the resource declares `filterable: false` is the same class of answer as a field it does not have — the
 * resource does not offer it here — so it is the same 400, with the same shape and `source.parameter`.
 */
const validateFilterFields = (
  node: unknown,
  entityClass: ClassType<object>,
  basePath: string[],
  fieldErrors: IJsonApiError[],
  typeErrors: IJsonApiError[]
): void => {
  if (!isPlainObject(node)) {
    return;
  }

  for (const [key, value] of Object.entries(node)) {
    if (key === '$or') {
      const groups = Array.isArray(value) ? value : isPlainObject(value) ? Object.values(value) : [];

      for (const group of groups) {
        validateFilterFields(group, entityClass, basePath, fieldErrors, typeErrors);
      }

      continue;
    }

    if (key.startsWith('$')) {
      continue;
    }

    const segments = key.split('.').filter(Boolean);

    if (segments.length === 0) {
      continue;
    }

    const resolution = resolveFieldPath(entityClass, segments, 'filterable');

    if (resolution.kind === 'unknown' || resolution.kind === 'refused') {
      fieldErrors.push(
        unknownFieldError([...basePath, ...segments.slice(0, resolution.depth + 1)], resolution.badSegment, 'filter')
      );

      continue;
    }

    const fullPath = [...basePath, ...segments];

    if (resolution.kind === 'relation') {
      if (!isPlainObject(value) || isOperatorObject(value)) {
        fieldErrors.push(relationShapeError(fullPath, resolution.propertyName));

        continue;
      }

      validateFilterFields(value, resolution.target, fullPath, fieldErrors, typeErrors);

      continue;
    }

    if (isPlainObject(value)) {
      if (!isOperatorObject(value)) {
        fieldErrors.push(columnShapeError(fullPath, resolution.propertyName, Object.keys(value)));

        continue;
      }

      const isJsonb = isJsonbColumnType(resolution.type);

      for (const operator of Object.keys(value)) {
        if (JSONB_ONLY_OPERATORS.has(operator) && !isJsonb) {
          typeErrors.push(
            operatorTypeError(fullPath, operator, `Operator "${operator.slice(1)}" requires a jsonb column.`)
          );
        } else if (OPERATORS_INVALID_ON_JSONB.has(operator) && isJsonb) {
          typeErrors.push(
            operatorTypeError(
              fullPath,
              operator,
              `Operator "${operator.slice(1)}" cannot be applied to a jsonb column; use a valueInAnyKey* operator instead.`
            )
          );
        } else if (ARRAY_ONLY_OPERATORS.has(operator) && !resolution.isArray) {
          typeErrors.push(
            operatorTypeError(fullPath, operator, `Operator "${operator.slice(1)}" requires an array column.`)
          );
        }
      }
    }
  }
};

/**
 * Converts a `filter` object to a TypeORM `where`. The base group is one AND object; each `$or` group is an additional
 * root-level object (TypeORM ORs the array). It takes the structure a URL is translated into: a field with a value or
 * with `$` operators, a relation with the fields of the related resource (nested, or as a dotted key), and `$or` with a
 * list of groups. Every condition on one field is kept — several operators, or one field spelled both nested and
 * dotted, are AND-ed. A relation is only ever filtered through the related resource's fields — a value or an operator
 * of its own is rejected — and a column only with a value or a group of known operators — any other object is
 * rejected.
 *
 * Errors name each parameter as a URL spells it (`filter[relation.field][op]`), wherever the filter came from.
 *
 * @throws JsonApiHttpException 400 when a filter targets a field/relation the resource does not have, one it declares
 *   `filterable: false` (`hidden` alone does **not** refuse it — the axes are independent), a value or operator placed
 *   directly on a relation instead of nesting a field of it, or an object under a column that is not a group of known
 *   operators.
 * @throws JsonApiHttpException 422 when an operator is incompatible with its column type, or a UUID column filter
 *   carries a malformed value.
 */
export function buildWhere<TEntity extends object>(
  filter: Record<string, unknown> | undefined,
  entityClass: ClassType<TEntity>
): FindOptionsWhere<TEntity>[] {
  if (!filter) {
    return [{}];
  }

  const fieldErrors: IJsonApiError[] = [];

  const typeErrors: IJsonApiError[] = [];

  validateFilterFields(filter, entityClass, [], fieldErrors, typeErrors);

  if (fieldErrors.length > 0) {
    throw new JsonApiHttpException(fieldErrors, HttpStatus.BAD_REQUEST);
  }

  const uuidErrors: IJsonApiError[] = [];

  validateFilterUuidValues(filter, entityClass, [], uuidErrors);

  const unprocessableErrors = [...typeErrors, ...uuidErrors];

  if (unprocessableErrors.length > 0) {
    throw new JsonApiHttpException(unprocessableErrors, HttpStatus.UNPROCESSABLE_ENTITY);
  }

  const { $or, ...rest } = filter;

  const andObject: Record<string, unknown> = {};

  for (const [rawPath, value] of Object.entries(rest)) {
    expandNode(andObject, rawPath.split('.').filter(Boolean), value);
  }

  // Each array entry is OR-ed by TypeORM. Drop the base AND object when it is
  // empty so a pure `$or` filter doesn't degrade to `WHERE TRUE OR …`. A filter
  // mixing top-level keys with `$or` ORs the base group with each `$or` group.
  const where: Record<string, unknown>[] = Object.keys(andObject).length > 0 ? [andObject] : [];

  // The filter of a URL carries its groups as an ARRAY; programmatic callers may
  // pass an object. Accept both forms — same as the DTO validator.
  const orGroups = Array.isArray($or) ? $or : isPlainObject($or) ? Object.values($or) : [];

  for (const group of orGroups) {
    if (!isPlainObject(group)) {
      continue;
    }

    const part: Record<string, unknown> = {};

    for (const [rawPath, value] of Object.entries(group)) {
      expandNode(part, rawPath.split('.').filter(Boolean), value);
    }

    if (Object.keys(part).length > 0) {
      where.push(part);
    }
  }

  // Dynamic filter objects are built as plain records; TypeORM's FindOptionsWhere
  // mapped type cannot be constructed with computed keys, so cast at the boundary.
  return (where.length > 0 ? where : [{}]) as FindOptionsWhere<TEntity>[];
}

/**
 * Converts `?sort=-createdAt,name` to a TypeORM `order` object. Every field must be a column of the resource (or a
 * column reached through a relation by dot-notation, nested for TypeORM) that the resource does not declare `sortable:
 * false`; unknown, non-column and refused fields are rejected with a 400, mirroring `?include` — otherwise an unknown
 * field reached TypeORM as an `EntityPropertyNotFoundError` 500.
 *
 * `hidden` alone does not make a field unsortable — the axes are independent — so ordering by a hidden column stays
 * possible (and observable) until the resource declares `sortable: false`.
 *
 * @throws JsonApiHttpException 400 listing every unsortable field.
 */
export function buildOrder<TEntity extends object>(
  entityClass: ClassType<TEntity>,
  sort?: string
): FindOptionsOrder<TEntity> | undefined {
  if (!sort) {
    return undefined;
  }

  const order: Record<string, unknown> = {};

  const errors: IJsonApiError[] = [];

  for (const token of sort
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)) {
    const descending = token.startsWith('-');

    const field = descending ? token.slice(1) : token;

    const segments = field.split('.').filter(Boolean);

    const resolution = resolveFieldPath(entityClass, segments, 'sortable');

    if (resolution.kind !== 'column') {
      errors.push(unknownFieldError([], field, 'sort'));

      continue;
    }

    setDeep(order, segments, descending ? 'DESC' : 'ASC');
  }

  if (errors.length > 0) {
    throw new JsonApiHttpException(errors, HttpStatus.BAD_REQUEST);
  }

  if (Object.keys(order).length === 0) {
    return undefined;
  }

  return order as FindOptionsOrder<TEntity>;
}

/**
 * Converts `?include=author,comments.author` to a TypeORM `relations` tree. Every path must be a relation of the
 * resource (or a nested relation reached by dot-notation) that the resource actually serves — a relation resolving to
 * `readable: false` is refused like an unknown one. Both are rejected with a 400, per the JSON:API spec for unsupported
 * `include`.
 *
 * @throws JsonApiHttpException 400 listing every unknown or refused relation path.
 */
export function buildRelations<TEntity extends object>(
  entityClass: ClassType<TEntity>,
  include?: string
): FindOptionsRelations<TEntity> | undefined {
  if (!include) {
    return undefined;
  }

  const relations: Record<string, unknown> = {};

  const invalidPaths: string[] = [];

  for (const candidate of include
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)) {
    const parts = candidate
      .split('.')
      .map((part) => part.trim())
      .filter(Boolean);

    if (parts.length === 0) {
      continue;
    }

    let currentEntity: ClassType<object> = entityClass;

    const visited = new Set<ClassType<object>>([entityClass]);

    let valid = true;

    let circular = false;

    for (const part of parts) {
      const target = getRelationTargetMap(currentEntity).get(part);

      if (!target) {
        valid = false;

        break;
      }

      // Per segment, like the filter/sort walk: `include=author.credentials` must not
      // reach a relation the resource declines to serve just because `author` does. A
      // refused segment is reported as an invalid path — the same answer an unknown one
      // gets, so the error discloses nothing about which of the two it was.
      if (!resolveJsonApiFieldAccess(currentEntity, part).readable) {
        valid = false;

        break;
      }

      if (visited.has(target)) {
        circular = true;

        break;
      }

      visited.add(target);

      currentEntity = target;
    }

    if (!valid) {
      invalidPaths.push(candidate);

      continue;
    }

    // A path that loops back to an entity already in the chain (e.g. `sessions.user`,
    // returning to the root resource) is redundant — ignore it (not an error, not loaded).
    if (circular) {
      continue;
    }

    let cursor = relations;

    for (let index = 0; index < parts.length; index++) {
      const part = parts[index];

      if (index === parts.length - 1) {
        if (!isPlainObject(cursor[part])) {
          cursor[part] = true;
        }

        continue;
      }

      if (!isPlainObject(cursor[part])) {
        cursor[part] = {};
      }

      cursor = cursor[part] as Record<string, unknown>;
    }
  }

  if (invalidPaths.length > 0) {
    throw new JsonApiHttpException(
      invalidPaths.map((path) => ({
        status: '400',
        code: 'badRequest',
        title: 'Invalid include',
        detail: `"${path}" is not an includable relation path of this resource.`,
        source: { parameter: 'include' },
      })),
      HttpStatus.BAD_REQUEST
    );
  }

  if (Object.keys(relations).length === 0) {
    return undefined;
  }

  return relations as FindOptionsRelations<TEntity>;
}

/**
 * Builds a TypeORM `select` from `?fields[type]=`, always including the id column.
 */
export function buildSelect<TEntity extends object>(
  entityClass: ClassType<TEntity>,
  fields?: JsonApiFieldsDto
): FindOptionsSelect<TEntity> | undefined {
  const metadata = reflector.get(JsonApiResource, entityClass);

  if (!metadata) {
    return undefined;
  }

  const requested = fields?.[metadata.resourceType];

  if (!requested || requested.length === 0) {
    return undefined;
  }

  const columnKeys = new Set<string>(getEntityColumnKeys(entityClass));

  // A requested field with no backing column (a computed attribute, e.g. an
  // `@AfterLoad` display field) cannot narrow the SQL select — and its source
  // columns are unknowable here — so load the full row and let the serializer
  // apply the sparse fieldset over the final attributes.
  if (requested.some((field) => !columnKeys.has(field))) {
    return undefined;
  }

  const select: Record<string, boolean> = { [metadata.idPropertyName]: true };

  for (const field of requested) {
    select[field] = true;
  }

  return select as FindOptionsSelect<TEntity>;
}

/**
 * Builds the full TypeORM `FindManyOptions` from JSON:API collection query params: filter → where, sort → order,
 * include → relations, fields → select, page → skip/take.
 */
export function buildFindManyOptions<TEntity extends object>(
  entityClass: ClassType<TEntity>,
  queryParameters: JsonApiQueryParamsDto
): FindManyOptions<TEntity> {
  const where = buildWhere(queryParameters.filter, entityClass);

  const order = buildOrder(entityClass, queryParameters.sort);

  const relations = buildRelations(entityClass, queryParameters.include);

  const select = buildSelect(entityClass, queryParameters.fields);

  const pageNumber = Math.max(1, Number(queryParameters.page?.number ?? 1));

  const pageSize = Math.max(1, Number(queryParameters.page?.size ?? DEFAULT_PAGE_SIZE));

  const options: FindManyOptions<TEntity> = {
    where,
    skip: (pageNumber - 1) * pageSize,
    take: pageSize,
  };

  // When both a sparse select and a sort are present, the ordered columns must
  // be selected too — otherwise TypeORM drops them and the sort silently no-ops.
  if (select && order) {
    const columnKeys = new Set<string>(getEntityColumnKeys(entityClass));

    for (const key of Object.keys(order)) {
      if (columnKeys.has(key)) {
        (select as Record<string, boolean>)[key] = true;
      }
    }
  }

  if (select) {
    options.select = select;
  }

  if (order) {
    options.order = order;
  }

  if (relations) {
    options.relations = relations;
  }

  return options;
}

/**
 * Builds `FindOneOptions` from single-resource query params (filter → where, include → relations, fields → select).
 * Callers add the primary-key `where`.
 */
export function buildFindOneOptions<TEntity extends object>(
  entityClass: ClassType<TEntity>,
  queryParameters: JsonApiSingleQueryParamsDto
): FindOneOptions<TEntity> {
  const where = buildWhere(queryParameters.filter, entityClass);

  const relations = buildRelations(entityClass, queryParameters.include);

  const select = buildSelect(entityClass, queryParameters.fields);

  const options: FindOneOptions<TEntity> = { where };

  if (select) {
    options.select = select;
  }

  if (relations) {
    options.relations = relations;
  }

  return options;
}
