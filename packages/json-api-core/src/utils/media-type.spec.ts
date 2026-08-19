import { describe, expect, it } from 'vitest';

import { includesJsonApiMediaType } from './media-type.js';

describe('includesJsonApiMediaType', () => {
  it('matches the canonical media type', () => {
    expect(includesJsonApiMediaType('application/vnd.api+json')).toBe(true);
  });

  it('ignores leading and trailing whitespace', () => {
    expect(includesJsonApiMediaType('   application/vnd.api+json   ')).toBe(true);
  });

  it('matches when the media type sits in a comma list', () => {
    expect(includesJsonApiMediaType('text/html, application/vnd.api+json;q=0.9')).toBe(true);
  });

  it('rejects plain JSON', () => {
    expect(includesJsonApiMediaType('application/json')).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(includesJsonApiMediaType('APPLICATION/VND.API+JSON')).toBe(true);
  });

  it('returns false for empty input', () => {
    expect(includesJsonApiMediaType('')).toBe(false);
  });
});
