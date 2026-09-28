import { describe, expect, it } from 'vitest';

import { toOneRelationshipId } from './relationship-linkage.js';

describe('toOneRelationshipId', () => {
  it('returns the id a to-one linkage names', () => {
    expect(toOneRelationshipId({ data: { type: 'profiles', id: 'p-1' } })).toBe('p-1');
  });

  it('returns undefined for an absent relationship', () => {
    expect(toOneRelationshipId()).toBeUndefined();
  });

  // `null` unsets the relationship: it names no id, so it must not read as one.
  it('returns undefined for an explicit null linkage', () => {
    expect(toOneRelationshipId({ data: null })).toBeUndefined();
  });

  it('returns undefined for a to-many linkage', () => {
    expect(toOneRelationshipId({ data: [{ type: 'profiles', id: 'p-1' }] })).toBeUndefined();
  });
});
