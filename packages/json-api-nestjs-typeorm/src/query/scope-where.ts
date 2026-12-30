import { FindOperator, type FindOptionsWhere, type ObjectLiteral } from 'typeorm';

import { andColumnConditions } from './and-column-conditions.js';

type WhereCondition = Record<string, unknown>;

/**
 * A condition every row must meet, or a list of several of which one must (TypeORM ORs a list).
 *
 * @since 0.1.0
 */
export type RowScope<TEntity extends ObjectLiteral = ObjectLiteral> =
  | FindOptionsWhere<TEntity>
  | FindOptionsWhere<TEntity>[];

/**
 * A nested condition — what a relation's `where` looks like — as opposed to a column's value or `FindOperator`.
 */
const isNestedCondition = (value: unknown): value is WhereCondition =>
  typeof value === 'object' &&
  value !== null &&
  !(value instanceof FindOperator) &&
  Object.getPrototypeOf(value) === Object.prototype;

/**
 * `branch` AND `scope`, as one condition object. A key only one side names is copied as is. Two nested conditions are
 * combined key by key, so a client filtering a relation keeps its condition next to the scope's on that relation. Two
 * column conditions become `And(...)` of both, the way the filter dialect combines conditions on one field. On a key
 * where one side is nested and the other is not, the two cannot be expressed in one object and the scope's is kept: the
 * result never reaches past the scope.
 */
const andCondition = (branch: WhereCondition, scope: WhereCondition): WhereCondition => {
  const combined: WhereCondition = { ...branch };

  for (const [key, scoped] of Object.entries(scope)) {
    const current = combined[key];

    if (current === undefined) {
      combined[key] = scoped;
    } else if (isNestedCondition(current) && isNestedCondition(scoped)) {
      combined[key] = andCondition(current, scoped);
    } else if (!isNestedCondition(current) && !isNestedCondition(scoped)) {
      combined[key] = andColumnConditions(current, scoped);
    } else {
      combined[key] = scoped;
    }
  }

  return combined;
};

/**
 * The branches of a `where` as plain conditions: one for a single object, each entry of a list, none for `undefined` or
 * an empty list (which TypeORM reads as no condition at all).
 */
const toBranches = <TEntity extends ObjectLiteral>(
  where: FindOptionsWhere<TEntity> | FindOptionsWhere<TEntity>[] | undefined
): WhereCondition[] => {
  if (where === undefined) {
    return [];
  }

  return (Array.isArray(where) ? where : [where]).map((branch) => branch as WhereCondition);
};

/**
 * A list of one condition as that condition. TypeORM reads both the same way; a caller that handed over a single object
 * gets one back.
 */
const asWhere = <TEntity extends ObjectLiteral>(
  conditions: FindOptionsWhere<TEntity>[]
): FindOptionsWhere<TEntity> | FindOptionsWhere<TEntity>[] => {
  const [single] = conditions;

  return conditions.length === 1 && single !== undefined ? single : conditions;
};

/**
 * ANDs a scope into every branch of a TypeORM `where`. The filter dialect turns `$or` into a list of branches that
 * TypeORM ORs together, so merging the scope into a single object would leave the other branches free; it has to land
 * in each of them. A scope that is itself several branches (one per rule that grants the caller some rows) multiplies:
 * every client branch AND every scope branch. An empty branch list would read as "no condition" to TypeORM, so it
 * becomes the scope alone.
 *
 * The scope narrows the client's condition and never replaces it: where both constrain the same column, a row must meet
 * both, so `filter[kind]=customer` under a `{ kind: 'staff' }` scope matches nothing instead of every staff row.
 *
 * @since 0.1.0
 *
 * @throws Error on an empty scope: it would match every row, and a scope that matches none is a refusal to raise before
 *   building a query.
 */
export const scopeWhere = <TEntity extends ObjectLiteral>(
  where: FindOptionsWhere<TEntity> | FindOptionsWhere<TEntity>[] | undefined,
  scope: RowScope<TEntity>
): FindOptionsWhere<TEntity> | FindOptionsWhere<TEntity>[] => {
  const scopes = toBranches(scope);

  if (scopes.length === 0) {
    throw new Error('An empty scope would match every row; a scope that matches none is a refusal, not a where.');
  }

  const branches = toBranches(where);

  const scoped = (branches.length === 0 ? [{}] : branches).flatMap((branch) =>
    scopes.map((scopeBranch) => andCondition(branch, scopeBranch) as FindOptionsWhere<TEntity>)
  );

  // A list of client branches stays a list, however many it holds; a single condition (or none) comes back as one
  // object unless the scope itself is several.
  return branches.length === 0 || !Array.isArray(where) ? asWhere(scoped) : scoped;
};

/**
 * Two scopes that must both hold — a service's fixed bound and the caller's reach, say — or whichever of the two
 * exists.
 *
 * @since 0.1.0
 */
export const andScopes = <TEntity extends ObjectLiteral>(
  first?: RowScope<TEntity>,
  second?: RowScope<TEntity>
): RowScope<TEntity> | undefined => {
  if (first === undefined) {
    return second;
  }

  return second === undefined ? first : scopeWhere(first, second);
};
