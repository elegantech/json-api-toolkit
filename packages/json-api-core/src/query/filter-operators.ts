/**
 * Supported `filter[...]` operators. A URL names them without the `$`, which the specification does not allow in a
 * parameter: `filter[age][gte]=18` is `{ age: { $gte: '18' } }` once `parseFilterParameters` has read it.
 *
 * This is the Elegant toolkit **filter dialect** — the JSON:API specification deliberately leaves filtering strategies
 * up to implementations ({@link https://jsonapi.org/format/1.1/#fetching-filtering}). Server layers map these operators
 * to ORM query operators.
 *
 * The `$valueInAnyKey*` and `$array*` operators are Postgres-specific on the server side (jsonb / array columns).
 *
 * @since 0.1.0
 */
export const FILTER_OPERATORS = [
  '$eq',
  '$ne',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$like',
  '$ilike',
  '$valueInAnyKeyEq',
  '$valueInAnyKeyLike',
  '$valueInAnyKeyIlike',
  '$arrayContains',
  '$arrayOverlap',
  '$in',
  '$between',
  '$isnull',
] as const;

/**
 * @since 0.1.0
 */
export type FilterOp = (typeof FILTER_OPERATORS)[number];

/**
 * @since 0.1.0
 */
export const ALLOWED_OPERATORS = new Set<FilterOp>(FILTER_OPERATORS);
