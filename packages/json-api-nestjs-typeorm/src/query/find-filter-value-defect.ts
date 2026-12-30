import type { EntityManager } from 'typeorm';

import {
  IS_ARRAY,
  IS_BOOLEAN,
  IS_ENUM,
  IS_INT,
  IS_ISO8601,
  IS_JSON,
  IS_NUMBER,
  IS_UUID,
  isUUID,
} from 'class-validator';

import type { ClassType } from '@elegantech/json-api-core';

import { findEntityColumnMetadata } from '#/entity/entity-introspection.js';
import {
  isBooleanColumnType,
  isDateColumnType,
  isIntegerColumnType,
  isNumericColumnType,
  isTimeColumnType,
  isUuidColumnType,
} from '#/entity/entity-metadata.js';
import { fitsNumberColumn } from '#/utils/fits-number-column.js';
import { resolveJsonApiFieldAccess } from '#/utils/json-api-field-access.js';
import { INTEGER_ID_PATTERN } from '#/utils/resource-id-format.js';

/**
 * The column a condition of a filter is about.
 *
 * @internal
 */
export interface IFilterColumn {
  entityClass: ClassType<object>;
  propertyName: string;
  type: unknown;
  isArray: boolean;
}

/**
 * Why a column cannot hold a value. `code` is the one class-validator gives to the same mistake in the body of a
 * request, so a client handles both alike.
 *
 * @internal
 */
export interface IFilterValueDefect {
  code: string;
  reason: string;
}

type ColumnKind = 'boolean' | 'date' | 'enum' | 'integer' | 'json' | 'number' | 'time' | 'uuid';

const MANAGED_DATE_MODES: ReadonlySet<string> = new Set(['createDate', 'deleteDate', 'updateDate']);

/**
 * What the values of a column are, or `undefined` when they are text or nothing this package knows how to check. The
 * columns TypeORM maintains are told by their mode, because their type is left to the driver.
 */
const kindOf = ({ entityClass, propertyName, type }: IFilterColumn): ColumnKind | undefined => {
  const metadata = findEntityColumnMetadata(entityClass, propertyName);

  if (metadata?.mode === 'version' || isIntegerColumnType(type)) {
    return 'integer';
  }

  if (MANAGED_DATE_MODES.has(metadata?.mode ?? '') || isDateColumnType(type)) {
    return 'date';
  }

  if (type === 'enum' || type === 'simple-enum') {
    return 'enum';
  }

  if (isNumericColumnType(type)) {
    return 'number';
  }

  if (isBooleanColumnType(type)) {
    return 'boolean';
  }

  if (isTimeColumnType(type)) {
    return 'time';
  }

  if (isUuidColumnType(type)) {
    return 'uuid';
  }

  return type === 'jsonb' ? 'json' : undefined;
};

/**
 * Whether the column takes the operators that look for a pattern. One whose type is unknown gets the benefit of the
 * doubt.
 *
 * @internal
 */
export const takesPatterns = (column: IFilterColumn): boolean => !column.isArray && kindOf(column) === undefined;

const NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

const TIME = String.raw`(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:0\d|1[0-4])(?::?[0-5]\d)?)?`;

const TIME_PATTERN = new RegExp(`^${TIME}$`);

const DATE_PATTERN = new RegExp(`^(?<day>(?!0000)\\d{4}-\\d{2}-\\d{2})(?:T${TIME})?$`);

/**
 * Whether `value` is a date of the calendar, with a time or without it. ISO 8601 has shorter forms, such as a year or a
 * week, that a date column does not read.
 */
const isDate = (value: string): boolean => {
  const day = DATE_PATTERN.exec(value)?.groups?.day;

  if (day === undefined) {
    return false;
  }

  const date = new Date(`${day}T00:00:00Z`);

  // February 30 becomes March 2 instead of being refused.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
};

const isJson = (value: string): boolean => {
  try {
    JSON.parse(value);

    return true;
  } catch {
    return false;
  }
};

/**
 * How each kind of column checks a value on its own. An enum depends on the column, so it goes apart.
 */
const RULES: Readonly<Record<Exclude<ColumnKind, 'enum'>, IFilterValueDefect & { accepts(value: string): boolean }>> = {
  boolean: {
    code: IS_BOOLEAN,
    reason: 'it must be true, false, 1 or 0',
    accepts: (value) => ['0', '1', 'false', 'true'].includes(value),
  },
  date: {
    code: IS_ISO8601,
    reason: 'it must be a date in ISO 8601, such as 2026-12-31 or 2026-12-31T23:59:59Z',
    accepts: isDate,
  },
  integer: {
    code: IS_INT,
    reason: 'it must be an integer',
    accepts: (value) => INTEGER_ID_PATTERN.test(value),
  },
  json: { code: IS_JSON, reason: 'it must be JSON', accepts: isJson },
  number: {
    code: IS_NUMBER,
    reason: 'it must be a number',
    accepts: (value) => NUMBER_PATTERN.test(value) && Number.isFinite(Number(value)),
  },
  time: {
    code: IS_ISO8601,
    reason: 'it must be a time in ISO 8601, such as 23:59:59',
    accepts: (value) => TIME_PATTERN.test(value),
  },
  uuid: { code: IS_UUID, reason: 'it must be a UUID', accepts: (value) => isUUID(value) },
};

/**
 * The labels of an enum, as TypeORM takes them: the values of an array, or those of a TypeScript enum without the keys
 * a numeric one adds.
 */
const enumLabels = ({ entityClass, propertyName }: IFilterColumn): string[] => {
  const labels = findEntityColumnMetadata(entityClass, propertyName)?.options.enum ?? [];

  return Array.isArray(labels)
    ? labels.map(String)
    : Object.entries(labels)
        .filter(([key]) => Number.isNaN(Number(key)))
        .map(([, label]) => String(label));
};

const findEnumDefect = (value: string, column: IFilterColumn): IFilterValueDefect | undefined => {
  const labels = enumLabels(column);

  if (labels.includes(value)) {
    return undefined;
  }

  // A field the resource hides does not tell its values.
  const { readable } = resolveJsonApiFieldAccess(column.entityClass, column.propertyName);

  return {
    code: IS_ENUM,
    reason: readable ? `it must be one of ${labels.join(', ')}` : 'it is not one of the values of the field',
  };
};

const findDefect = (
  value: string,
  column: IFilterColumn,
  manager: EntityManager | undefined
): IFilterValueDefect | undefined => {
  const kind = kindOf(column);

  if (kind === undefined) {
    return undefined;
  }

  if (kind === 'enum') {
    return findEnumDefect(value, column);
  }

  const { accepts, code, reason } = RULES[kind];

  if (!accepts(value)) {
    return { code, reason };
  }

  return (kind === 'integer' || kind === 'number') &&
    manager !== undefined &&
    !fitsNumberColumn(manager, column.entityClass, column.propertyName, value)
    ? { code, reason: 'it is out of range' }
    : undefined;
};

/**
 * Why `column` cannot hold `value`, or `undefined` when it can or when its type is one this package does not check. The
 * size of a number is checked only with `manager`, which knows the database.
 *
 * Without this the database refuses the query, and the mistake of a client comes back as a `500`.
 *
 * @internal
 */
export const findFilterValueDefect = (
  value: string,
  column: IFilterColumn,
  manager?: EntityManager
): IFilterValueDefect | undefined => {
  const defect = findDefect(value, column, manager);

  return defect !== undefined && value === 'null'
    ? { ...defect, reason: `${defect.reason}, and isnull is what matches a field with no value` }
    : defect;
};

/**
 * The form PostgreSQL gives to an array: members between braces, in quotes when they are not a plain word.
 */
const ARRAY_PATTERN = /^\{(?:(?:"(?:[^"\\]|\\.)*"|[^{}",\\\s]+)(?:,(?:"(?:[^"\\]|\\.)*"|[^{}",\\\s]+))*)?\}$/s;

const ARRAY_MEMBER_PATTERN = /"(?<quoted>(?:[^"\\]|\\.)*)"|(?<plain>[^{}",\\\s]+)/gs;

/**
 * The same for a value compared with a whole array, and not with its members.
 *
 * @internal
 */
export const findArrayDefect = (
  value: string,
  column: IFilterColumn,
  manager?: EntityManager
): IFilterValueDefect | undefined => {
  if (!ARRAY_PATTERN.test(value)) {
    return {
      code: IS_ARRAY,
      reason: 'the field is an array, and arrayContains or arrayOverlap are what look for its members',
    };
  }

  for (const { groups } of value.matchAll(ARRAY_MEMBER_PATTERN)) {
    const defect = findFilterValueDefect(groups?.quoted ?? groups?.plain ?? '', column, manager);

    if (defect !== undefined) {
      return defect;
    }
  }

  return undefined;
};

/**
 * The same for the value of `isnull`, which is a boolean whatever the column is.
 *
 * @internal
 */
export const findIsNullDefect = (value: string): IFilterValueDefect | undefined => {
  const { accepts, code, reason } = RULES.boolean;

  return accepts(value) ? undefined : { code, reason };
};

/**
 * The same for the text of any value: PostgreSQL has no null character, not even in a text column.
 *
 * @internal
 */
export const findTextDefect = (value: string): IFilterValueDefect | undefined =>
  value.includes('\0') ? { code: 'IsJsonApiFilter', reason: 'it has a null character' } : undefined;
