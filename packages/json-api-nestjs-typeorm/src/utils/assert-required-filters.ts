import { HttpStatus } from '@nestjs/common';

import type { IJsonApiError, JsonApiFilterDto } from '@elegantech/json-api-core';

import { isOperatorObject, isPlainObject } from '#/dto/json-api-query-params.dto.js';
import { JSON_API_ERROR_CODES } from '#/errors/json-api-error-codes.js';
import { JsonApiHttpException } from '#/errors/json-api-http.exception.js';

export interface IAssertRequiredFiltersOptions {
  /**
   * Transport status of the refusal. `400` by default: a parameter the route requires is missing from the request. Pass
   * `403` where the filter is not a detail of the query but what scopes the collection to the caller — there its
   * absence is not a malformed request but one this caller may not make.
   */
  status?: HttpStatus;
}

/**
 * `profile.id` → `filter[profile][id]`, the spelling the error points at.
 */
const asParameter = (path: string): string =>
  `filter${path
    .split('.')
    .map((segment) => `[${segment}]`)
    .join('')}`;

/**
 * Collects the leaves under `node` keyed by their dotted path. An operator object is a leaf; `$` members that are not
 * part of one (`$or` groups among them) are skipped, as the query layer skips them when it builds the base condition.
 */
const collectLeaves = (node: unknown, path: string[], leaves: Map<string, unknown>): void => {
  if (isPlainObject(node) && !isOperatorObject(node)) {
    for (const [key, value] of Object.entries(node)) {
      if (!key.startsWith('$')) {
        collectLeaves(value, [...path, key], leaves);
      }
    }

    return;
  }

  leaves.set(path.join('.'), node);
};

/**
 * The base condition of `filter` as leaves keyed by dotted path, read the way the query layer reads it: a top-level key
 * may be dotted (`filter[profile.id]`) as well as nested (`filter[profile][id]`). The `$or` groups stay out — a
 * condition that holds in one branch scopes nothing.
 */
const baseConditionLeaves = (filter: JsonApiFilterDto | undefined): Map<string, unknown> => {
  const leaves = new Map<string, unknown>();

  for (const [key, value] of Object.entries(filter ?? {})) {
    if (!key.startsWith('$')) {
      collectLeaves(value, key.split('.').filter(Boolean), leaves);
    }
  }

  return leaves;
};

/**
 * The one value a leaf pins its path to: a bare value, or the `$eq` of an operator object — the query layer AND-s the
 * operators of one field, so any others next to it only narrow that value further. Without an `$eq`, an operator
 * (`$in`, `$ne`, a range) may match many values or none, so it cannot satisfy a filter whose purpose is to pin the
 * collection to one thing. The empty string names no value either, and nor does the literal `null`, which the query
 * layer passes on as a `null` rather than as the string.
 */
const singleValueOf = (leaf: unknown): string | undefined => {
  const value = isPlainObject(leaf) ? leaf['$eq'] : leaf;

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  return typeof value === 'string' && value !== '' && value !== 'null' ? value : undefined;
};

/**
 * The single value `filter` pins `path` to, read the way {@link assertRequiredFilters} reads it — nested or dotted, a
 * bare value or an `$eq`, never a condition inside an `$or` group — but taken as an answer rather than as a refusal:
 * `undefined` when the path is absent or names no single value. For a collection that pins itself only when the caller
 * is bounded, and lists everything for one who is not.
 */
export const readSingleFilterValue = (filter: JsonApiFilterDto | undefined, path: string): string | undefined =>
  singleValueOf(baseConditionLeaves(filter).get(path));

/**
 * Requires a collection's query to pin each of the given filter paths to a single value, and hands back what they
 * resolved to — so the value a route relies on comes from the same place that demanded it.
 *
 * A collection is sometimes only meaningful scoped: the records of one profile, the versions of one lineage. The nested
 * route that says so in its path often has a flat twin where the same scope travels in the filter, and without this the
 * flat twin silently means "everyone's".
 *
 * A path is satisfied by a bare value or an `$eq` in the base condition of the filter, spelled nested or dotted. A
 * condition inside an `$or` group does not count, since the other branches are not bound by it. The refusal is one
 * JSON:API error per unsatisfied path, all at once, each with `source.parameter` naming the parameter the client did
 * not send — so the answer says what is missing, not merely that something is.
 *
 * @example
 *   const { 'profile.id': profileId } = assertRequiredFilters(query.filter, ['profile.id']);
 *
 * @throws JsonApiHttpException when a path is absent, or is present without naming a single value.
 */
export const assertRequiredFilters = <TPath extends string>(
  filter: JsonApiFilterDto | undefined,
  paths: readonly TPath[],
  options: IAssertRequiredFiltersOptions = {}
): Record<TPath, string> => {
  const status = options.status ?? HttpStatus.BAD_REQUEST;

  const leaves = baseConditionLeaves(filter);

  const resolved: Partial<Record<TPath, string>> = {};

  const errors: IJsonApiError[] = [];

  for (const path of paths) {
    const value = singleValueOf(leaves.get(path));

    if (value === undefined) {
      const parameter = asParameter(path);

      errors.push({
        status: String(status),
        code: JSON_API_ERROR_CODES.REQUIRED_FILTER,
        detail: `This collection requires \`${parameter}\` to name a single value.`,
        source: { parameter },
      });

      continue;
    }

    resolved[path] = value;
  }

  if (errors.length > 0) {
    throw new JsonApiHttpException(errors, status);
  }

  return resolved as Record<TPath, string>;
};
