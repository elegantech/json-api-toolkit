import { FindOperator, type FindOptionsWhere } from 'typeorm';

import { andColumnConditions } from './and-column-conditions.js';

type WhereCondition = Record<string, unknown>;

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
 * ANDs a fixed condition into every branch of a TypeORM `where`. The filter dialect turns `$or` into an array of
 * branches that TypeORM ORs together, so merging the scope into a single object would leave the other branches free; it
 * has to land in each of them. An empty branch list would read as "no condition" to TypeORM, so it becomes the scope
 * alone.
 *
 * The scope narrows the client's condition and never replaces it: where both constrain the same column, a row must meet
 * both, so `filter[kind]=customer` under a `{ kind: 'staff' }` scope matches nothing instead of every staff row.
 */
export const scopeWhere = <TEntity>(
  where: FindOptionsWhere<TEntity> | FindOptionsWhere<TEntity>[] | undefined,
  scope: FindOptionsWhere<TEntity>
): FindOptionsWhere<TEntity> | FindOptionsWhere<TEntity>[] => {
  if (where === undefined) {
    return scope;
  }

  const scopeCondition = scope as WhereCondition;

  if (Array.isArray(where)) {
    return where.length === 0
      ? scope
      : where.map((branch) => andCondition(branch as WhereCondition, scopeCondition) as FindOptionsWhere<TEntity>);
  }

  return andCondition(where as WhereCondition, scopeCondition) as FindOptionsWhere<TEntity>;
};
