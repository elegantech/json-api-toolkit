import { isBooleanColumnType, isNumericColumnType } from '#/entity/entity-metadata.js';

/**
 * @internal
 */
export type FilterValue = string | number | boolean | null;

const BOOLEANS: ReadonlyMap<string, boolean> = new Map([
  ['false', false],
  ['true', true],
]);

/**
 * The number `value` spells, or the text itself when a JavaScript number would lose something of it: the last digits of
 * a `bigint`, or the decimals of a `numeric`. The database reads the text as well.
 */
const toNumber = (value: string): number | string => {
  const number = Number(value);

  const isExact = Number.isSafeInteger(number) || (Number.isFinite(number) && String(number) === value);

  return isExact && value.trim() !== '' ? number : value;
};

/**
 * Reads the value of a filter, which a URL always carries as text, for a column of type `type`.
 *
 * The type decides and never the looks of the value: `007` is a number in an integer column, and three characters in a
 * text one. Any type that is neither a number nor a boolean takes the text as it is, and the database reads it.
 *
 * A `null` that is not text comes from a filter built in code. It stays, so TypeORM reports it: `$isnull` is what
 * matches a field with no value.
 *
 * `findFilterValueDefect` goes first, so the text is one the column can hold.
 *
 * @internal
 */
export const toFilterValue = (value: unknown, type: unknown): FilterValue => {
  if (value === null) {
    return null;
  }

  const text = String(value);

  if (isNumericColumnType(type)) {
    return toNumber(text);
  }

  if (isBooleanColumnType(type)) {
    return BOOLEANS.get(text) ?? text;
  }

  return text;
};
