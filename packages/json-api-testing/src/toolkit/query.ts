import { type FilterOp, isOperatorObject, isPlainObject } from '@elegantech/json-api-core';

/**
 * Scalar filter value; numbers and booleans are stringified on serialization.
 *
 * @since 0.1.0
 */
export type FilterScalar = string | number | boolean;

/**
 * Value accepted by a filter operator; array values (`$in`, `$between`, `$arrayContains`, ...) join with commas.
 *
 * @since 0.1.0
 */
export type FilterOperatorValue = FilterScalar | Array<string | number>;

/**
 * Operator map for a single field, e.g. `{ $gte: 18, $lt: 65 }`.
 *
 * @since 0.1.0
 */
export type FilterOperatorMap = Partial<Record<FilterOp, FilterOperatorValue>>;

/**
 * A field filter: a scalar shorthand for equality, or an operator map.
 *
 * @since 0.1.0
 */
export type FilterValue = FilterScalar | FilterOperatorMap;

/**
 * Filters for a set of fields, allowing one relation-nesting level (`{ author: { name: { $ilike: 'jane' } } }`).
 *
 * @since 0.1.0
 */
export type FilterFields = Record<string, FilterValue | Record<string, FilterValue>>;

/**
 * The `filter` member of the Elegant toolkit dialect: field filters plus optional `$or` groups. It is written as a
 * filter built in code, with `$` operators; {@link jsonApiQuery} gives it the names of a URL.
 *
 * The index signature includes the `$or` group type (instead of intersecting `FilterFields` with a `$or`-only member)
 * so object literals with `$or` remain directly assignable.
 *
 * @since 0.1.0
 */
export interface JsonApiFilter {
  [field: string]: FilterValue | Record<string, FilterValue> | FilterFields[] | undefined;

  $or?: FilterFields[];
}

/**
 * Typed representation of a JSON:API query string in the Elegant toolkit dialect.
 *
 * @since 0.1.0
 */
export interface JsonApiQuery {
  filter?: JsonApiFilter;
  page?: { number?: number; size?: number };
  sort?: string | string[];
  include?: string | string[];
  fields?: Record<string, string | string[]>;
}

const isFilterScalar = (value: unknown): value is FilterScalar =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

const encodeScalar = (value: FilterScalar): string => encodeURIComponent(String(value));

const encodeList = (value: string | readonly string[]): string =>
  typeof value === 'string' ? encodeScalar(value) : value.map((entry) => encodeScalar(entry)).join(',');

const encodeFilterValue = (value: unknown): string | undefined => {
  if (isFilterScalar(value)) {
    return encodeScalar(value);
  }

  // The values of $in, $between, $arrayContains and $arrayOverlap join with commas.
  return Array.isArray(value) && value.every((entry) => isFilterScalar(entry))
    ? encodeList(value.map(String))
    : undefined;
};

/**
 * Appends one parameter per condition of `fields`. The path of a field goes in the first brackets, with dots between
 * its names, and the operator in the second ones, without its `$`: `filter[author.name][ilike]=jane`. `path` is the
 * relation `fields` belong to.
 */
const appendFilterFields = (
  parts: string[],
  prefix: string,
  fields: Record<string, unknown>,
  path: readonly string[] = []
): void => {
  const append = (parameter: string, value: unknown): void => {
    const encoded = encodeFilterValue(value);

    if (encoded !== undefined) {
      parts.push(`${parameter}=${encoded}`);
    }
  };

  for (const [name, value] of Object.entries(fields)) {
    const fieldPath = [...path, name];

    const parameter = `${prefix}[${encodeURIComponent(fieldPath.join('.'))}]`;

    if (!isPlainObject(value)) {
      append(parameter, value);
    } else if (isOperatorObject(value)) {
      for (const [operator, operand] of Object.entries(value)) {
        append(`${parameter}[${operator.slice(1)}]`, operand);
      }
    } else {
      appendFilterFields(parts, prefix, value, fieldPath);
    }
  }
};

const appendFilter = (parts: string[], { $or = [], ...fields }: JsonApiFilter): void => {
  appendFilterFields(parts, 'filter', fields);

  for (const [index, group] of $or.entries()) {
    appendFilterFields(parts, `filter[or][${index}]`, group);
  }
};

/**
 * Serializes a {@link JsonApiQuery} into a query string using bracket notation (`filter[age][gte]=18`,
 * `filter[or][0][author.name]=Jane`, `page[number]=2`, `fields[users]=name,email`), the names the server package reads
 * once `qs` has parsed them.
 *
 * Keys and values are percent-encoded with `encodeURIComponent`, keeping the structural `[`/`]` of the key path and the
 * commas joining list values literal.
 *
 * @since 0.1.0
 *
 * @returns `''` when the query is empty, otherwise a string starting with `?`.
 */
export const jsonApiQuery = (query: JsonApiQuery): string => {
  const parts: string[] = [];

  if (query.filter !== undefined) {
    appendFilter(parts, query.filter);
  }

  if (query.page?.number !== undefined) {
    parts.push(`page[number]=${encodeScalar(query.page.number)}`);
  }

  if (query.page?.size !== undefined) {
    parts.push(`page[size]=${encodeScalar(query.page.size)}`);
  }

  if (query.sort !== undefined) {
    parts.push(`sort=${encodeList(query.sort)}`);
  }

  if (query.include !== undefined) {
    parts.push(`include=${encodeList(query.include)}`);
  }

  if (query.fields !== undefined) {
    for (const [resourceType, fieldList] of Object.entries(query.fields)) {
      parts.push(`fields[${encodeURIComponent(resourceType)}]=${encodeList(fieldList)}`);
    }
  }

  return parts.length > 0 ? `?${parts.join('&')}` : '';
};
