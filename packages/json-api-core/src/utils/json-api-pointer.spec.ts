import { describe, expect, it } from 'vitest';

import { jsonApiPointerFromPath, plainJsonPointerFromPath } from './json-api-pointer.js';

describe('jsonApiPointerFromPath', () => {
  it('returns /data for the bare data segment', () => {
    expect(jsonApiPointerFromPath('data')).toBe('/data');
  });

  it('maps data.id', () => {
    expect(jsonApiPointerFromPath('data.id')).toBe('/data/id');
  });

  it('maps data.type', () => {
    expect(jsonApiPointerFromPath('data.type')).toBe('/data/type');
  });

  it('maps simple attributes', () => {
    expect(jsonApiPointerFromPath('data.attributes.email')).toBe('/data/attributes/email');
  });

  it('maps nested attributes', () => {
    expect(jsonApiPointerFromPath('data.attributes.profile.locale')).toBe('/data/attributes/profile/locale');
  });

  it('maps to-one relationship identifiers', () => {
    expect(jsonApiPointerFromPath('data.relationships.company.data.id')).toBe('/data/relationships/company/data/id');
  });

  it('maps to-many relationship identifiers by index', () => {
    expect(jsonApiPointerFromPath('data.relationships.tags.data.0.id')).toBe('/data/relationships/tags/data/0/id');
  });

  it('maps relationship attribute paths', () => {
    expect(jsonApiPointerFromPath('data.relationships.company.data.attributes.name')).toBe(
      '/data/relationships/company/data/attributes/name'
    );
  });

  it('maps a violation on the relationships member itself', () => {
    expect(jsonApiPointerFromPath('data.relationships')).toBe('/data/relationships');
  });

  it('maps the document members that live beside `data`', () => {
    expect(jsonApiPointerFromPath('meta')).toBe('/meta');

    expect(jsonApiPointerFromPath('meta.note')).toBe('/meta/note');

    expect(jsonApiPointerFromPath('jsonapi')).toBe('/jsonapi');
  });

  it('maps the members a resource object carries beside its attributes', () => {
    expect(jsonApiPointerFromPath('data.meta')).toBe('/data/meta');

    expect(jsonApiPointerFromPath('data.links.self')).toBe('/data/links/self');
  });

  it('falls back to attributes when the path is not JSON:API-shaped', () => {
    expect(jsonApiPointerFromPath('email')).toBe('/data/attributes/email');
  });

  it('handles empty input', () => {
    expect(jsonApiPointerFromPath('')).toBe('/data/attributes');
  });
});

describe('plainJsonPointerFromPath', () => {
  it('maps a top-level property', () => {
    expect(plainJsonPointerFromPath('refreshToken')).toBe('/refreshToken');
  });

  it('maps a nested property without a data/attributes envelope', () => {
    expect(plainJsonPointerFromPath('credentials.password')).toBe('/credentials/password');
  });

  it('maps array indices', () => {
    expect(plainJsonPointerFromPath('items.0.name')).toBe('/items/0/name');
  });

  it('escapes reserved characters per RFC 6901', () => {
    expect(plainJsonPointerFromPath('a~b./c')).toBe('/a~0b/~1c');
  });

  it('returns the whole-document pointer for empty input', () => {
    expect(plainJsonPointerFromPath('')).toBe('');
  });
});
