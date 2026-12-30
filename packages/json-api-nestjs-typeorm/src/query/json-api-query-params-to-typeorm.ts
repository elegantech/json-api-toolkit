import { HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ArrayContains,
  ArrayOverlap,
  Between,
  type EntityManager,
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
  type ObjectLiteral,
  Raw,
} from 'typeorm';

import { MAX_INCLUDE_DEPTH } from '#/constants.js';
import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';
import {
  type FilterOp,
  isOperatorObject,
  isPlainObject,
  type JsonApiFieldsDto,
  type JsonApiQueryParamsDto,
  type JsonApiSingleQueryParamsDto,
} from '#/dto/json-api-query-params.dto.js';
import {
  getEntityColumnKeys,
  getEntityRelationIdsMetadata,
  getEntityRelationsMetadata,
} from '#/entity/entity-introspection.js';
import {
  getArrayColumnSet,
  getColumnTypeMap,
  getRelationTargetMap,
  getToOneLinkageKey,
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
import { type FilterValue, toFilterValue } from './filter-value.js';
import {
  findArrayDefect,
  findFilterValueDefect,
  findIsNullDefect,
  findTextDefect,
  type IFilterColumn,
  type IFilterValueDefect,
  takesPatterns,
} from './find-filter-value-defect.js';
import { scopeWhere } from './scope-where.js';

const reflector = new Reflector();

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
 * The pattern of a `like`: anywhere in the text, unless the client places the `%` itself.
 */
const toPattern = (raw: unknown): string => {
  const text = String(raw);

  return text.includes('%') ? text : `%${text}%`;
};

/**
 * Maps each filter operator to its TypeORM `FindOperator`. `read` converts a value to the type of the column; patterns
 * and the values of a dictionary are text whatever the column is, so they do without it.
 */
const opMap: Record<FilterOp, (raw: unknown, read: (value: unknown) => FilterValue) => unknown> = {
  $eq: (raw, read) => read(raw),
  $ne: (raw, read) => Not(read(raw)),
  $gt: (raw, read) => MoreThan(read(raw)),
  $gte: (raw, read) => MoreThanOrEqual(read(raw)),
  $lt: (raw, read) => LessThan(read(raw)),
  $lte: (raw, read) => LessThanOrEqual(read(raw)),
  $like: (raw) => Like(toPattern(raw)),
  $ilike: (raw) => ILike(toPattern(raw)),
  // The `$valueInAnyKey*` operators search any value of a JSONB dictionary column (Postgres only).
  $valueInAnyKeyEq: (raw) =>
    Raw((alias) => `EXISTS (SELECT 1 FROM jsonb_each_text(${alias}) AS kv WHERE kv.value = :q)`, { q: String(raw) }),
  $valueInAnyKeyLike: (raw) =>
    Raw((alias) => `EXISTS (SELECT 1 FROM jsonb_each_text(${alias}) AS kv WHERE kv.value LIKE :q)`, {
      q: toPattern(raw),
    }),
  $valueInAnyKeyIlike: (raw) =>
    Raw((alias) => `EXISTS (SELECT 1 FROM jsonb_each_text(${alias}) AS kv WHERE kv.value ILIKE :q)`, {
      q: toPattern(raw),
    }),
  // Postgres array-column operators: containment (`@>`) and overlap (`&&`).
  $arrayContains: (raw, read) => ArrayContains(ensureArray(raw).map((item) => read(item))),
  $arrayOverlap: (raw, read) => ArrayOverlap(ensureArray(raw).map((item) => read(item))),
  $in: (raw, read) => In(ensureArray(raw).map((item) => read(item))),
  $between: (raw, read) => {
    const [first = null, second = first] = ensureArray(raw).map((item) => read(item));

    return Between(first, second);
  },
  $isnull: (raw) => (raw === true || raw === 'true' || raw === '1' ? IsNull() : Not(IsNull())),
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

type FieldPathResolution =
  | ({ kind: 'column' } & IFilterColumn)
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
          entityClass: cursor,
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

/**
 * The operators that look for a pattern, which only text has.
 */
const PATTERN_OPERATORS = new Set<string>(['$like', '$ilike']);

/**
 * The operators whose value is text whatever the column is.
 */
const TEXT_OPERATORS = new Set<string>([...PATTERN_OPERATORS, ...JSONB_ONLY_OPERATORS]);

/**
 * The operators whose value is a list.
 */
const LIST_OPERATORS = new Set<string>([...ARRAY_ONLY_OPERATORS, '$in', '$between']);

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

const valueError = (
  path: string[],
  operator: string | undefined,
  value: string,
  { code, reason }: IFilterValueDefect
): IJsonApiError => ({
  status: '422',
  code,
  title: 'Validation failed',
  detail: `Value '${value}' is not valid: ${reason}.`,
  source: { parameter: formatFilterParameter(path, operator) },
  meta: { value },
});

/**
 * The errors of the values one condition compares `column` with. A `null` of a filter built in code is left for TypeORM
 * to report.
 */
const findValueErrors = (
  path: string[],
  operator: string | undefined,
  raw: unknown,
  column: IFilterColumn,
  manager: EntityManager | undefined
): IJsonApiError[] => {
  if (raw === null || raw === undefined) {
    return [];
  }

  const values = LIST_OPERATORS.has(operator ?? '') ? ensureArray(raw) : [String(raw)];

  const findDefect = (value: string): IFilterValueDefect | undefined => {
    if (operator === '$isnull') {
      return findIsNullDefect(value);
    }

    if (TEXT_OPERATORS.has(operator ?? '')) {
      return undefined;
    }

    return column.isArray && !ARRAY_ONLY_OPERATORS.has(operator ?? '')
      ? findArrayDefect(value, column, manager)
      : findFilterValueDefect(value, column, manager);
  };

  return values.flatMap((value) => {
    const defect = findTextDefect(value) ?? findDefect(value);

    return defect ? [valueError(path, operator, value, defect)] : [];
  });
};

/**
 * Walks the filter tree validating (1) every field / relation path exists on the resource **and is `filterable`** —
 * else a 400, mirroring `?include` —, (2) a relation carries a nested object of the related resource's fields, never a
 * value or an operator of its own — else a 400 too —, (3) a column carries a value or a group of known operators, never
 * a nested object — else a 400 as well —, (4) each operator suits its column type — else a 422 (`$valueInAnyKey*` needs
 * a jsonb column, LIKE a text one; comparison operators cannot apply to jsonb) — and (5) the column can hold each value
 * — else a 422 too. Without this an unknown field or a scalar on a relation hit TypeORM as an
 * `EntityPropertyNotFoundError` 500, an object on a column reached the database serialized as a parameter, and a
 * mismatch of the operator or the value failed there too. The 400 (shape) and 422 (operator/type) errors are collected
 * separately so the caller throws the right status.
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
  typeErrors: IJsonApiError[],
  manager: EntityManager | undefined
): void => {
  if (!isPlainObject(node)) {
    return;
  }

  for (const [key, value] of Object.entries(node)) {
    if (key === '$or') {
      const groups = Array.isArray(value) ? value : isPlainObject(value) ? Object.values(value) : [];

      for (const group of groups) {
        validateFilterFields(group, entityClass, basePath, fieldErrors, typeErrors, manager);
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

      validateFilterFields(value, resolution.target, fullPath, fieldErrors, typeErrors, manager);

      continue;
    }

    if (isPlainObject(value)) {
      if (!isOperatorObject(value)) {
        fieldErrors.push(columnShapeError(fullPath, resolution.propertyName, Object.keys(value)));

        continue;
      }

      const isJsonb = isJsonbColumnType(resolution.type);

      for (const [operator, raw] of Object.entries(value)) {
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
        } else if (PATTERN_OPERATORS.has(operator) && !takesPatterns(resolution)) {
          typeErrors.push(
            operatorTypeError(fullPath, operator, `Operator "${operator.slice(1)}" requires a text column.`)
          );
        } else {
          typeErrors.push(...findValueErrors(fullPath, operator, raw, resolution, manager));
        }
      }

      continue;
    }

    typeErrors.push(...findValueErrors(fullPath, undefined, value, resolution, manager));
  }
};

/**
 * Expands a single filter node into `target`: primitive → equality, `$`-leaf → operator, else recurse. Each value is
 * read for the type of the column its path leads to. Conditions that land on the same field are AND-ed ({@link
 * addCondition}).
 */
const expandNode = (
  target: Record<string, unknown>,
  entityClass: ClassType<object>,
  path: string[],
  node: unknown
): void => {
  // A bare value is an equality.
  const conditions = isPlainObject(node) ? node : { $eq: node };

  if (!isOperatorObject(conditions)) {
    for (const [key, value] of Object.entries(conditions)) {
      if (!key.startsWith('$')) {
        expandNode(target, entityClass, [...path, key], value);
      }
    }

    return;
  }

  const resolution = resolveFieldPath(entityClass, path);

  const columnType = resolution.kind === 'column' ? resolution.type : undefined;

  const read = (value: unknown): FilterValue => toFilterValue(value, columnType);

  for (const [operator, raw] of Object.entries(conditions)) {
    addCondition(target, path, opMap[operator as FilterOp](raw, read));
  }
};

/**
 * The conditions of a group, AND-ed in one TypeORM `where` object.
 */
const expandGroup = (
  group: Record<string, unknown>,
  entityClass: ClassType<object>
): FindOptionsWhere<ObjectLiteral> => {
  const where: Record<string, unknown> = {};

  for (const [rawPath, value] of Object.entries(group)) {
    expandNode(where, entityClass, rawPath.split('.').filter(Boolean), value);
  }

  // Dynamic filter objects are built as plain records; TypeORM's FindOptionsWhere
  // mapped type cannot be constructed with computed keys, so cast at the boundary.
  return where as FindOptionsWhere<ObjectLiteral>;
};

/**
 * Converts a `filter` object to a TypeORM `where`: one object per `$or` group (TypeORM ORs the array), each with the
 * conditions outside `$or` as well, since a row has to meet those whichever group it matches. It takes the structure a
 * URL is translated into: a field with a value or with `$` operators, a relation with the fields of the related
 * resource (nested, or as a dotted key), and `$or` with a list of groups. Every condition on one field is kept —
 * several operators, or one field spelled both nested and dotted, are AND-ed. A relation is only ever filtered through
 * the related resource's fields — a value or an operator of its own is rejected — and a column only with a value or a
 * group of known operators — any other object is rejected.
 *
 * Errors name each parameter as a URL spells it (`filter[relation.field][op]`), wherever the filter came from.
 *
 * @since 0.1.0
 *
 * @param manager Tells how large a number each column can hold. Without it only its digits are checked.
 *
 * @throws JsonApiHttpException 400 when a filter targets a field/relation the resource does not have, one it declares
 *   `filterable: false` (`hidden` alone does **not** refuse it — the axes are independent), a value or operator placed
 *   directly on a relation instead of nesting a field of it, or an object under a column that is not a group of known
 *   operators.
 * @throws JsonApiHttpException 422 when an operator is incompatible with its column type, or a value is not one the
 *   column can hold.
 */
export function buildWhere<TEntity extends object>(
  filter: Record<string, unknown> | undefined,
  entityClass: ClassType<TEntity>,
  manager?: EntityManager
): FindOptionsWhere<TEntity>[] {
  if (!filter) {
    return [{}];
  }

  const fieldErrors: IJsonApiError[] = [];

  const typeErrors: IJsonApiError[] = [];

  validateFilterFields(filter, entityClass, [], fieldErrors, typeErrors, manager);

  if (fieldErrors.length > 0) {
    throw new JsonApiHttpException(fieldErrors, HttpStatus.BAD_REQUEST);
  }

  if (typeErrors.length > 0) {
    throw new JsonApiHttpException(typeErrors, HttpStatus.UNPROCESSABLE_ENTITY);
  }

  const { $or, ...base } = filter;

  const baseWhere = expandGroup(base, entityClass);

  // The filter of a URL carries its groups as an ARRAY; programmatic callers may
  // pass an object. Accept both forms — same as the DTO validator.
  const orGroups = Array.isArray($or) ? $or : isPlainObject($or) ? Object.values($or) : [];

  // A group without conditions is left out: it would match every row and undo the others.
  const groups = orGroups
    .filter((group) => isPlainObject(group))
    .map((group) => expandGroup(group, entityClass))
    .filter((group) => Object.keys(group).length > 0);

  return (groups.length > 0 ? scopeWhere(groups, baseWhere) : [baseWhere]) as FindOptionsWhere<TEntity>[];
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
 * @since 0.1.0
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
 * `readable: false` is refused like an unknown one — and chain no more than {@link MAX_INCLUDE_DEPTH} relationships.
 * The others are rejected with a 400, per the JSON:API spec for unsupported `include`.
 *
 * A path may return to a resource type it has been through, such as `author.articles` or the `parent` of a category: it
 * leads to other resources, so it is loaded like any other.
 *
 * @since 0.1.0
 *
 * @throws JsonApiHttpException 400 listing every unknown, refused or too long relation path.
 */
export function buildRelations<TEntity extends object>(
  entityClass: ClassType<TEntity>,
  include?: string
): FindOptionsRelations<TEntity> | undefined {
  if (!include) {
    return undefined;
  }

  const relations: Record<string, unknown> = {};

  const refusals: string[] = [];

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

    if (parts.length > MAX_INCLUDE_DEPTH) {
      refusals.push(`"${candidate}" chains more than ${MAX_INCLUDE_DEPTH} relationships.`);

      continue;
    }

    let currentEntity: ClassType<object> = entityClass;

    let valid = true;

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

      currentEntity = target;
    }

    if (!valid) {
      refusals.push(`"${candidate}" is not an includable relation path of this resource.`);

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

  if (refusals.length > 0) {
    throw new JsonApiHttpException(
      refusals.map((detail) => ({
        status: '400',
        code: 'badRequest',
        title: 'Invalid include',
        detail,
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
 * Builds a TypeORM `select` from `?fields[type]=`, always including the id column. A relationship the fieldset names
 * adds the column its linkage is read from, when it has one: what `include` loads does not depend on this `select`.
 *
 * @since 0.1.0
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

  const relationTypes = new Map(
    getEntityRelationsMetadata(entityClass).map(({ propertyName, relationType }) => [propertyName, relationType])
  );

  const relationIdKeys = new Set(getEntityRelationIdsMetadata(entityClass).map(({ propertyName }) => propertyName));

  const select: Record<string, boolean> = { [metadata.idPropertyName]: true };

  for (const field of requested) {
    if (columnKeys.has(field)) {
      select[field] = true;

      continue;
    }

    const relationType = relationTypes.get(field);

    // Neither a column nor a relationship (a computed attribute, e.g. an `@AfterLoad` display field) cannot narrow the
    // SQL select — and its source columns are unknowable here — so load the full row and let the serializer apply the
    // sparse fieldset over the final attributes.
    if (relationType === undefined) {
      return undefined;
    }

    // The linkage of a to-many relationship comes from the loaded collection, never from this row.
    if (relationType === 'one-to-many' || relationType === 'many-to-many') {
      continue;
    }

    const linkageKey = getToOneLinkageKey(field);

    if (columnKeys.has(linkageKey)) {
      select[linkageKey] = true;
    } else if (relationIdKeys.has(linkageKey)) {
      // A `@RelationId` with no column of its own cannot be selected by name: only the full row brings its value.
      return undefined;
    }
  }

  return select as FindOptionsSelect<TEntity>;
}

/**
 * Builds the full TypeORM `FindManyOptions` from JSON:API collection query params: filter → where, sort → order,
 * include → relations, fields → select, page → skip/take. `manager` is the one of {@link buildWhere}.
 *
 * @since 0.1.0
 */
export function buildFindManyOptions<TEntity extends object>(
  entityClass: ClassType<TEntity>,
  queryParameters: JsonApiQueryParamsDto,
  manager?: EntityManager
): FindManyOptions<TEntity> {
  const where = buildWhere(queryParameters.filter, entityClass, manager);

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
 *
 * @since 0.1.0
 */
export function buildFindOneOptions<TEntity extends object>(
  entityClass: ClassType<TEntity>,
  queryParameters: JsonApiSingleQueryParamsDto,
  manager?: EntityManager
): FindOneOptions<TEntity> {
  const where = buildWhere(queryParameters.filter, entityClass, manager);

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
