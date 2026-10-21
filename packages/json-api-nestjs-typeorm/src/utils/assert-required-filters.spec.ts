import { HttpStatus } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import type { IJsonApiError } from '@elegantech/json-api-core';

import { JsonApiHttpException } from '#/errors/json-api-http.exception.js';

import { assertRequiredFilters, readSingleFilterValue } from './assert-required-filters.js';

/**
 * The status and errors `run` refuses with; fails the test when it does not throw a JSON:API error.
 */
const refusalOf = (run: () => unknown): { status: number; errors: IJsonApiError[] } => {
  try {
    run();
  } catch (error) {
    if (error instanceof JsonApiHttpException) {
      return { status: error.getStatus(), errors: (error.getResponse() as { errors: IJsonApiError[] }).errors };
    }

    throw error;
  }

  throw new Error('Expected the call to throw.');
};

describe('assertRequiredFilters', () => {
  it('returns the value of a nested relation path', () => {
    expect(assertRequiredFilters({ profile: { id: 'p-1' } }, ['profile.id'])).toEqual({ 'profile.id': 'p-1' });
  });

  it('reads a top-level column path', () => {
    expect(assertRequiredFilters({ agentId: 'a-1' }, ['agentId'])).toEqual({ agentId: 'a-1' });
  });

  // The query layer accepts both spellings, so demanding one of them would refuse a valid query.
  it('reads the dotted spelling of the same path', () => {
    expect(assertRequiredFilters({ 'profile.id': 'p-1' }, ['profile.id'])).toEqual({ 'profile.id': 'p-1' });

    expect(assertRequiredFilters({ 'profile.owner': { id: 'u-1' } }, ['profile.owner.id'])).toEqual({
      'profile.owner.id': 'u-1',
    });
  });

  it('accepts an explicit $eq, which names the same single value', () => {
    expect(assertRequiredFilters({ profile: { id: { $eq: 'p-1' } } }, ['profile.id'])).toEqual({ 'profile.id': 'p-1' });
  });

  // The operators of one field are AND-ed, so the others can only narrow the value `$eq` names.
  it('accepts $eq next to other operators', () => {
    expect(assertRequiredFilters({ profile: { id: { $eq: 'p-1', $ne: 'p-2' } } }, ['profile.id'])).toEqual({
      'profile.id': 'p-1',
    });
  });

  it('accepts a number, as a programmatic caller may pass one', () => {
    expect(assertRequiredFilters({ tenantId: 7 }, ['tenantId'])).toEqual({ tenantId: '7' });
  });

  // An operator that may match many rows (or none) cannot satisfy a filter
  // whose purpose is to pin the collection to one thing.
  it.each([
    ['$in', { $in: ['p-1'] }],
    ['$ne', { $ne: 'p-1' }],
    ['a range', { $gte: 'p-1', $lte: 'p-9' }],
  ])('refuses %s', (_label, condition) => {
    const { errors } = refusalOf(() => assertRequiredFilters({ profile: { id: condition } }, ['profile.id']));

    expect(errors[0]?.code).toBe('json-api/REQUIRED_FILTER');
  });

  it.each([
    ['the empty string', ''],
    ['the literal null', 'null'],
  ])('refuses %s, which names no value', (_label, value) => {
    const { errors } = refusalOf(() => assertRequiredFilters({ profile: { id: value } }, ['profile.id']));

    expect(errors[0]?.code).toBe('json-api/REQUIRED_FILTER');
  });

  // The other branches are not bound by it, so it scopes nothing.
  it('does not count a condition inside an $or group', () => {
    const { errors } = refusalOf(() =>
      assertRequiredFilters({ $or: [{ profile: { id: 'p-1' } }, { day: '2026-09-01' }] }, ['profile.id'])
    );

    expect(errors[0]?.source).toEqual({ parameter: 'filter[profile][id]' });
  });

  it('points at the parameter the client did not send', () => {
    const { errors } = refusalOf(() => assertRequiredFilters(undefined, ['profile.id']));

    expect(errors[0]?.source).toEqual({ parameter: 'filter[profile][id]' });

    expect(errors[0]?.detail).toContain('`filter[profile][id]`');
  });

  it('reports every unsatisfied path at once, not just the first', () => {
    const { errors } = refusalOf(() => assertRequiredFilters({}, ['profile.id', 'day']));

    expect(errors.map((error) => error.source)).toEqual([
      { parameter: 'filter[profile][id]' },
      { parameter: 'filter[day]' },
    ]);
  });

  it('defaults to 400 and honours an explicit status', () => {
    expect(refusalOf(() => assertRequiredFilters({}, ['profile.id']))).toMatchObject({
      status: 400,
      errors: [{ status: '400' }],
    });

    expect(refusalOf(() => assertRequiredFilters({}, ['profile.id'], { status: HttpStatus.FORBIDDEN }))).toMatchObject({
      status: 403,
      errors: [{ status: '403' }],
    });
  });
});

// The same reading, as an answer: a collection that pins itself only for a bounded caller asks instead of demanding.
describe('readSingleFilterValue', () => {
  it('reads a pinned path, nested, dotted or as an $eq', () => {
    expect(readSingleFilterValue({ profile: { id: 'p-1' } }, 'profile.id')).toBe('p-1');

    expect(readSingleFilterValue({ 'profile.id': 'p-1' }, 'profile.id')).toBe('p-1');

    expect(readSingleFilterValue({ profile: { id: { $eq: 'p-1', $ne: 'p-2' } } }, 'profile.id')).toBe('p-1');
  });

  it('is undefined for a path that is absent or not pinned to one value', () => {
    expect(readSingleFilterValue(undefined, 'profile.id')).toBeUndefined();

    expect(readSingleFilterValue({ name: 'Ana' }, 'profile.id')).toBeUndefined();

    expect(readSingleFilterValue({ profile: { id: { $in: ['p-1', 'p-2'] } } }, 'profile.id')).toBeUndefined();

    expect(readSingleFilterValue({ $or: [{ profile: { id: 'p-1' } }] }, 'profile.id')).toBeUndefined();

    expect(readSingleFilterValue({ profile: { id: '' } }, 'profile.id')).toBeUndefined();
  });
});
