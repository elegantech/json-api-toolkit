import { And, Equal, FindOperator } from 'typeorm';

/**
 * A column condition as a `FindOperator`, so it can be an operand of `And`: an operator as is, a bare value as
 * `Equal(value)`. `null` gets no reading of its own either — the dialect matches `NULL` through `$isnull`.
 */
const asOperator = (condition: unknown): FindOperator<unknown> =>
  condition instanceof FindOperator ? (condition as FindOperator<unknown>) : Equal(condition);

/**
 * Two conditions on one column as the single `where` value TypeORM takes per key, met only by a row that meets both:
 * `And(current, next)`, flattened when `current` already is an `And`, so each further condition extends the list
 * instead of nesting it.
 *
 * @internal
 */
export const andColumnConditions = (current: unknown, next: unknown): FindOperator<unknown> => {
  const operands =
    current instanceof FindOperator && current.type === 'and'
      ? [...(current.value as FindOperator<unknown>[])]
      : [asOperator(current)];

  return And(...operands, asOperator(next));
};
