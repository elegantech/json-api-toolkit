import { describe, expect, it } from 'vitest';

import {
  assertJsonApiContentType,
  assertJsonApiDocument,
  assertJsonApiErrorObject,
  assertJsonApiResourceIdentifier,
  assertJsonApiResourceObject,
} from './assertions.js';

describe('assertJsonApiDocument', () => {
  it('returns silently and narrows valid documents', () => {
    const document: unknown = { data: { type: 'articles', id: '1' } };

    assertJsonApiDocument(document);

    // Compile-time proof of the narrowing: `data` is reachable without casts.
    expect('data' in document).toBe(true);
  });

  it('throws an Error listing every issue as `path: message` lines', () => {
    const invalid = { data: null, errors: [], extra: 1 };

    expect(() => {
      assertJsonApiDocument(invalid);
    }).toThrowError(Error);

    try {
      assertJsonApiDocument(invalid);
    } catch (error) {
      const lines = (error as Error).message.split('\n');

      expect(lines[0]).toBe('Invalid JSON:API document:');

      expect(lines.slice(1)).toEqual([
        '$: must not contain both `data` and `errors`',
        '$.extra: is not a valid top-level member',
      ]);
    }
  });
});

describe('assertJsonApiResourceObject', () => {
  it('accepts valid resource objects and honours version options', () => {
    expect(() => {
      assertJsonApiResourceObject({ type: 'articles', id: '1' });
    }).not.toThrow();

    expect(() => {
      assertJsonApiResourceObject({ type: 'articles', lid: 'local-1' });
    }).not.toThrow();

    expect(() => {
      assertJsonApiResourceObject({ type: 'articles', lid: 'local-1' }, { version: '1.0' });
    }).toThrowError(/\$\.lid: is not supported in JSON:API 1\.0/);
  });

  it('throws on invalid resource objects', () => {
    expect(() => {
      assertJsonApiResourceObject({ id: '1' });
    }).toThrowError(/Invalid JSON:API resource object:\n\$\.type: must be a non-empty string/);
  });
});

describe('assertJsonApiResourceIdentifier', () => {
  it('accepts valid identifiers and rejects resource-object members', () => {
    expect(() => {
      assertJsonApiResourceIdentifier({ type: 'people', id: '9' });
    }).not.toThrow();

    expect(() => {
      assertJsonApiResourceIdentifier({ type: 'people', id: '9', attributes: {} });
    }).toThrowError(/\$\.attributes: must not be present/);
  });
});

describe('assertJsonApiErrorObject', () => {
  it('accepts valid error objects and rejects invalid ones', () => {
    expect(() => {
      assertJsonApiErrorObject({ status: '404' });
    }).not.toThrow();

    expect(() => {
      assertJsonApiErrorObject({ status: 404 });
    }).toThrowError(/Invalid JSON:API error object:\n\$\.status: must be a string/);
  });
});

describe('assertJsonApiContentType', () => {
  it('narrows the header to string on success', () => {
    const header: string | undefined = 'application/vnd.api+json';

    assertJsonApiContentType(header);

    // Compile-time proof of the narrowing: string methods are reachable.
    expect(header.toLowerCase()).toBe('application/vnd.api+json');
  });

  it('throws on missing or wrong headers', () => {
    expect(() => {
      assertJsonApiContentType();
    }).toThrowError(/Invalid JSON:API content type:\ncontent-type: is missing/);

    expect(() => {
      assertJsonApiContentType('text/html');
    }).toThrowError(/content-type: must be the JSON:API media type/);
  });
});
