import { describe, expect, it } from 'vitest';

import { isOperatorObject, isPlainObject, isValidJsonApiFilter } from './filter-grammar.js';

describe('isPlainObject', () => {
  it('accepts plain objects', () => {
    expect(isPlainObject({})).toBe(true);

    expect(isPlainObject({ a: 1 })).toBe(true);
  });

  it('rejects arrays, null and primitives', () => {
    expect(isPlainObject([])).toBe(false);

    expect(isPlainObject(null)).toBe(false);

    expect(isPlainObject('a')).toBe(false);

    expect(isPlainObject(1)).toBe(false);
  });
});

describe('isOperatorObject', () => {
  it('accepts objects whose keys are all recognised operators', () => {
    expect(isOperatorObject({ $eq: 'a' })).toBe(true);

    expect(isOperatorObject({ $gte: 1, $lte: 10 })).toBe(true);
  });

  it('rejects empty objects', () => {
    expect(isOperatorObject({})).toBe(false);
  });

  it('rejects unknown $-prefixed keys', () => {
    expect(isOperatorObject({ $regexp: 'a' })).toBe(false);
  });

  it('rejects mixed operator and field keys', () => {
    expect(isOperatorObject({ $eq: 'a', name: 'b' })).toBe(false);
  });
});

describe('isValidJsonApiFilter', () => {
  it('accepts primitives as equality leaves', () => {
    expect(isValidJsonApiFilter('value')).toBe(true);

    expect(isValidJsonApiFilter(10)).toBe(true);

    expect(isValidJsonApiFilter(null)).toBe(true);
  });

  it('accepts field equality and operator leaves', () => {
    expect(isValidJsonApiFilter({ name: 'foo' })).toBe(true);

    expect(isValidJsonApiFilter({ age: { $gte: 18 } })).toBe(true);
  });

  it('accepts nested relation filters', () => {
    expect(isValidJsonApiFilter({ company: { name: { $ilike: 'acme' } } })).toBe(true);
  });

  it('accepts $or groups as arrays', () => {
    expect(
      isValidJsonApiFilter({
        $or: [{ countriesScope: { $isnull: true } }, { countriesScope: { $arrayContains: 'PE' } }],
      })
    ).toBe(true);
  });

  it('accepts $or groups as index-keyed objects (query-string form)', () => {
    expect(
      isValidJsonApiFilter({
        $or: {
          0: { status: 'active' },
          1: { status: 'pending' },
        },
      })
    ).toBe(true);
  });

  it('rejects stray $-prefixed keys outside operator leaves', () => {
    expect(isValidJsonApiFilter({ $regexp: 'a' })).toBe(false);

    expect(isValidJsonApiFilter({ name: { $like: 'a', extra: 'b' } })).toBe(false);
  });

  it('rejects malformed $or groups', () => {
    expect(isValidJsonApiFilter({ $or: 'not-a-group' })).toBe(false);

    expect(isValidJsonApiFilter({ $or: ['not-a-group'] })).toBe(false);

    expect(isValidJsonApiFilter({ $or: [{ $regexp: 'a' }] })).toBe(false);
  });

  it('validates sibling fields next to a $or group', () => {
    expect(isValidJsonApiFilter({ $or: [{ a: 1 }], status: { $eq: 'active' } })).toBe(true);

    expect(isValidJsonApiFilter({ $or: [{ a: 1 }], status: { $bogus: 'x' } })).toBe(false);
  });
});
