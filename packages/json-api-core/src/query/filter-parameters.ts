import type { JsonApiFilterDto } from './query-param.types.js';

import { isOperatorObject, isPlainObject } from './filter-grammar.js';
import { ALLOWED_OPERATORS, FILTER_OPERATORS, type FilterOp } from './filter-operators.js';

/**
 * @since 0.4.0
 */
export interface IFilterParametersOptions {
  /**
   * Also reads the names of earlier versions, which the specification does not allow: operators and groups with a `$`,
   * and one pair of brackets per relation (`filter[author][name][$ilike]`, `filter[$or][0][status]`). The last brackets
   * are then an operator whenever they name one, so the field `in` of a relation is only reached as
   * `filter[author.in]`.
   *
   * Defaults to `false`. It will be removed in 1.0.
   */
  legacyNames?: boolean;
}

/**
 * @since 0.4.0
 */
export interface IFilterParameterError {
  /**
   * The parameter as the client wrote it, e.g. `filter[age][$gte]`.
   */
  parameter: string;

  /**
   * What is wrong with it and, when there is one, the right spelling.
   */
  detail: string;
}

/**
 * @since 0.4.0
 */
export interface IParsedFilterParameters {
  /**
   * The structure the toolkit reads, with `$` operators and nested relations. It lacks the parameters in `errors`.
   */
  filter: JsonApiFilterDto;

  errors: IFilterParameterError[];
}

/**
 * One `filter[…]…=value`: what each pair of brackets holds, and the value.
 */
interface IFilterParameter {
  names: string[];
  value: unknown;
}

/**
 * A member name the specification allows.
 *
 * @see {@link https://jsonapi.org/format/1.1/#document-member-names}
 */
const LEGAL_NAME = /^[\dA-Za-z\u{80}-\u{10FFFF}](?:[-\w \u{80}-\u{10FFFF}]*[\dA-Za-z\u{80}-\u{10FFFF}])?$/u;

/**
 * How many names a path takes. Each one becomes a nested object, and whoever walks the filter recurses through them: a
 * path of thousands, which fits in a URL, would overflow the stack.
 */
const MAX_PATH_NAMES = 20;

const OPERATOR_NAMES = FILTER_OPERATORS.map((operator) => operator.slice(1)).join(', ');

const isIndex = (key: string): boolean => /^\d+$/.test(key);

/**
 * The operator some brackets name, with or without its `$`.
 */
const operatorOf = (name: string): FilterOp | undefined =>
  [name, `$${name}`].find((candidate): candidate is FilterOp => ALLOWED_OPERATORS.has(candidate as FilterOp));

const inBrackets = (names: readonly string[]): string => names.map((name) => `[${name}]`).join('');

/**
 * What the brackets that filter `path` hold.
 */
const namesOf = (path: readonly string[], operator?: string): string[] => [
  path.join('.'),
  ...(operator === undefined ? [] : [operator.replace(/^\$/, '')]),
];

/**
 * The name of the parameter that filters `path`: `(['author', 'name'], '$ilike')` is `filter[author.name][ilike]`.
 *
 * @since 0.4.0
 */
export const formatFilterParameter = (path: readonly string[], operator?: string): string =>
  `filter${inBrackets(namesOf(path, operator))}`;

/**
 * A list the way `qs` hands it over: an array, or an object keyed by index when it is longer than its `arrayLimit`.
 */
const asList = (node: unknown): unknown[] | undefined => {
  if (Array.isArray(node)) {
    return node;
  }

  return isPlainObject(node) && Object.keys(node).length > 0 && Object.keys(node).every((key) => isIndex(key))
    ? Object.values(node)
    : undefined;
};

/**
 * What the brackets of a key hold. It is the key itself, except past the `depth` of `qs`, which leaves the rest of the
 * name in a single key (`[name][$ilike]`).
 */
const namesOfKey = (key: string): string[] =>
  key.startsWith('[') && key.endsWith(']') ? key.slice(1, -1).split('][') : [key];

/**
 * The parameters that `node`, found under `names`, was parsed from. `qs` merges `filter[age]=20&filter[age][ne]=30`
 * into a list that holds the value next to an object with the rest: each of them is a parameter of its own.
 */
const parametersOf = (node: unknown, names: string[]): IFilterParameter[] => {
  const list = asList(node);

  if (list) {
    const nested = list.filter((item) => isPlainObject(item));

    if (nested.length === 0) {
      return [{ names, value: list }];
    }

    const values = list.filter((item) => !isPlainObject(item));

    return [
      ...(values.length === 0 ? [] : [{ names, value: values.length === 1 ? values[0] : values }]),
      ...nested.flatMap((item) => parametersOf(item, names)),
    ];
  }

  return isPlainObject(node) ? parametersIn(node, names) : [{ names, value: node }];
};

/**
 * The parameters whose next brackets are the keys of `nodes`.
 */
const parametersIn = (nodes: Readonly<Record<string, unknown>>, names: string[] = []): IFilterParameter[] =>
  Object.entries(nodes).flatMap(([key, node]) => parametersOf(node, [...names, ...namesOfKey(key)]));

/**
 * Splits what `filter[or]` holds: a number followed by a field is a group; anything else filters a field called `or`.
 */
const splitGroups = (node: unknown): { groups: [index: string, group: Record<string, unknown>][]; rest: unknown } => {
  if (!Array.isArray(node) && !isPlainObject(node)) {
    return { groups: [], rest: node };
  }

  const groups: [string, Record<string, unknown>][] = [];

  const rest: [string, unknown][] = [];

  for (const [key, value] of Object.entries(node)) {
    if (isIndex(key) && isPlainObject(value)) {
      groups.push([key, value]);
    } else {
      rest.push([key, value]);
    }
  }

  return { groups, rest: rest.length > 0 ? Object.fromEntries(rest) : undefined };
};

/**
 * Adds a condition to `target`, next to the ones the field already has. `false` when they do not fit together: the
 * field already has that operator, or it is compared while another path goes through it as a relation.
 */
const addCondition = (
  target: Record<string, unknown>,
  path: readonly string[],
  operator: FilterOp | undefined,
  value: unknown
): boolean => {
  const field = path.at(-1) ?? '';

  let cursor = target;

  for (const name of path.slice(0, -1)) {
    const next = Object.hasOwn(cursor, name) ? cursor[name] : {};

    if (!isPlainObject(next) || isOperatorObject(next)) {
      return false;
    }

    cursor[name] = next;

    cursor = next;
  }

  if (!Object.hasOwn(cursor, field)) {
    cursor[field] = operator === undefined ? value : { [operator]: value };

    return true;
  }

  const current = cursor[field];

  // A bare value is an equality, which is the only way to write it next to other operators.
  const conditions = isPlainObject(current) ? current : { $eq: current };

  const key = operator ?? '$eq';

  if (!isOperatorObject(conditions) || Object.hasOwn(conditions, key)) {
    return false;
  }

  cursor[field] = { ...conditions, [key]: value };

  return true;
};

/**
 * Why `name` cannot be part of a path, or `undefined` when it can.
 */
const refusedNameDetail = (name: string): string | undefined => {
  if (name.startsWith('$')) {
    return (
      `"${name}" is not a legal name. An operator goes after the field, without "$": ${OPERATOR_NAMES}. ` +
      'A group of alternatives is written as "filter[or][0][field]".'
    );
  }

  if (!LEGAL_NAME.test(name)) {
    return (
      `"${name}" is not a legal name: it starts and ends with a letter or a digit, and holds nothing else but "-", "_" ` +
      'and spaces.'
    );
  }

  // `constructor`, `prototype` and the like: validation pipes drop them from any object, and the filter would be
  // ignored.
  return name in Object.prototype || name === 'prototype' ? `"${name}" cannot be the name of a field.` : undefined;
};

/**
 * Why `path` cannot be filtered, or `undefined` when it can.
 */
const refusedPathDetail = (path: readonly string[]): string | undefined =>
  path.length > MAX_PATH_NAMES
    ? `The path of a field takes up to ${MAX_PATH_NAMES} names, and this one has ${path.length}.`
    : path.map((name) => refusedNameDetail(name)).find((detail) => detail !== undefined);

/**
 * `unknownOperator` is what the last brackets hold when it is not an operator. Only the resource could tell whether the
 * client meant one or a field of a relation, so the detail answers both.
 */
const misplacedNameDetail = (rightName: string, unknownOperator: string | undefined): string =>
  unknownOperator === undefined
    ? `Write this parameter as "${rightName}".`
    : `"${unknownOperator}" is not an operator: ${OPERATOR_NAMES}. ` +
      `If it is a field of a relation, write this parameter as "${rightName}".`;

const CLASH_DETAIL =
  'Another filter of the request rules this one out: a field takes each operator once, and it is either compared or a ' +
  'relation to filter through.';

/**
 * Translates the `filter` parameters of a URL, already parsed by brackets, into the structure the toolkit reads.
 *
 * In the URL, the first brackets hold the path of a field, with dots between its names, and the second ones an
 * operator: `filter[author.name][ilike]=jane` becomes `{ author: { name: { $ilike: 'jane' } } }`. The position tells
 * them apart, so no field name is reserved. `filter[or][0][…]` is a group of alternatives and becomes an item of
 * `$or`.
 *
 * Whether a field exists, or takes the operator, is not checked here.
 *
 * @since 0.4.0
 */
export const parseFilterParameters = (
  parameters: Readonly<Record<string, unknown>>,
  { legacyNames = false }: IFilterParametersOptions = {}
): IParsedFilterParameters => {
  const errors: IFilterParameterError[] = [];

  /**
   * The conditions of the base group, or of one in `or`. `prefix` is what the brackets before their names hold, as the
   * client wrote them and as they should be.
   */
  const read = (
    parametersFound: readonly IFilterParameter[],
    prefix: { written: string[]; right: string[] }
  ): Record<string, unknown> => {
    const conditions: Record<string, unknown> = {};

    for (const { names, value } of parametersFound) {
      const last = names.at(-1) ?? '';

      const operator = names.length > 1 ? operatorOf(last) : undefined;

      const path = (operator === undefined ? names : names.slice(0, -1)).flatMap((name) => name.split('.'));

      const parameter = `filter${inBrackets([...prefix.written, ...names])}`;

      const rightName = `filter${inBrackets([...prefix.right, ...namesOf(path, operator)])}`;

      const refusedPath = refusedPathDetail(path);

      if (refusedPath !== undefined) {
        errors.push({ parameter, detail: refusedPath });
      } else if (!legacyNames && parameter !== rightName) {
        const unknownOperator = names.length > 1 && operator === undefined ? last : undefined;

        errors.push({ parameter, detail: misplacedNameDetail(rightName, unknownOperator) });
      } else if (!addCondition(conditions, path, operator, value)) {
        errors.push({ parameter, detail: CLASH_DETAIL });
      }
    }

    return conditions;
  };

  const base: IFilterParameter[] = [];

  const $or: Record<string, unknown>[] = [];

  for (const [key, node] of Object.entries(parameters)) {
    if (key !== 'or' && key !== '$or') {
      base.push(...parametersOf(node, namesOfKey(key)));

      continue;
    }

    const { groups, rest } = splitGroups(node);

    if (rest !== undefined) {
      base.push(...parametersOf(rest, [key]));
    }

    for (const [index, group] of groups) {
      $or.push(read(parametersIn(group), { written: [key, index], right: ['or', index] }));
    }
  }

  return { filter: { ...read(base, { written: [], right: [] }), ...($or.length > 0 && { $or }) }, errors };
};
