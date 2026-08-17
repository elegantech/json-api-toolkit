import type { FilterOp } from '@elegantech/json-api-core';

/**
 * Scalar filter value; numbers and booleans are stringified on serialization.
 */
export type FilterScalar = string | number | boolean;

/**
 * Value accepted by a filter operator; array values (`$in`, `$between`, `$arrayContains`, ...) join with commas.
 */
export type FilterOperatorValue = FilterScalar | Array<string | number>;

/**
 * Operator map for a single field, e.g. `{ $gte: 18, $lt: 65 }`.
 */
export type FilterOperatorMap = Partial<Record<FilterOp, FilterOperatorValue>>;

/**
 * A field filter: a scalar shorthand for equality, or an operator map.
 */
export type FilterValue = FilterScalar | FilterOperatorMap;

/**
 * Filters for a set of fields, allowing one relation-nesting level (`filter[author][name][$ilike]=...`).
 */
export type FilterFields = Record<string, FilterValue | Record<string, FilterValue>>;

/**
 * The `filter` member of the Elegant toolkit dialect: field filters plus optional `$or` groups, serialized with numeric
 * indices (`filter[$or][0][status]=active`).
 *
 * The index signature includes the `$or` group type (instead of intersecting `FilterFields` with a `$or`-only member)
 * so object literals with `$or` remain directly assignable.
 */
export interface JsonApiFilter {
  [field: string]: FilterValue | Record<string, FilterValue> | FilterFields[] | undefined;

  $or?: FilterFields[];
}

/**
 * Typed representation of a JSON:API query string in the Elegant toolkit dialect.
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

// Key segments keep `$` literal so operator and `$or` keys stay readable (`filter[age][$gte]=1`); `qs` decodes both
// forms identically.
const encodeKey = (key: string): string => encodeURIComponent(key).replaceAll('%24', '$');

const encodeList = (value: string | readonly string[]): string =>
  typeof value === 'string' ? encodeScalar(value) : value.map((entry) => encodeScalar(entry)).join(',');

const appendFilterEntry = (parts: string[], keyPath: string, value: unknown): void => {
  if (isFilterScalar(value)) {
    parts.push(`${keyPath}=${encodeScalar(value)}`);

    return;
  }

  if (Array.isArray(value)) {
    if (value.every((entry) => isFilterScalar(entry))) {
      // Operator array values ($in, $between, $arrayContains, $arrayOverlap) join with commas.
      parts.push(`${keyPath}=${value.map((entry) => encodeScalar(entry)).join(',')}`);
    } else {
      // $or groups: arrays of field-filter objects, serialized with numeric indices.
      for (const [index, entry] of value.entries()) {
        appendFilterEntry(parts, `${keyPath}[${index}]`, entry);
      }
    }

    return;
  }

  if (typeof value === 'object' && value !== null) {
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) {
        appendFilterEntry(parts, `${keyPath}[${encodeKey(key)}]`, entry);
      }
    }
  }
};

/**
 * Serializes a {@link JsonApiQuery} into a query string using bracket notation (`filter[age][$gte]=18`,
 * `page[number]=2`, `fields[users]=name,email`), the format Express' extended query parser (`qs`) round-trips.
 *
 * Keys and values are percent-encoded with `encodeURIComponent`, keeping the structural `[`/`]` of the key path and the
 * commas joining list values literal.
 *
 * @returns `''` when the query is empty, otherwise a string starting with `?`.
 */
export const jsonApiQuery = (query: JsonApiQuery): string => {
  const parts: string[] = [];

  if (query.filter !== undefined) {
    appendFilterEntry(parts, 'filter', query.filter);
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
      parts.push(`fields[${encodeKey(resourceType)}]=${encodeList(fieldList)}`);
    }
  }

  return parts.length > 0 ? `?${parts.join('&')}` : '';
};
