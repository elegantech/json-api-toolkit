import { describe, expect, it } from 'vitest';

import type { JsonApiIssue } from './types.js';

import {
  validateJsonApiContentType,
  validateJsonApiDocument,
  validateJsonApiErrorObject,
  validateJsonApiResourceIdentifier,
  validateJsonApiResourceObject,
} from './validators.js';

const pathsOf = (issues: readonly JsonApiIssue[]): string[] => issues.map((issue) => issue.path);

const validArticle = {
  type: 'articles',
  id: '1',
  attributes: { title: 'JSON:API' },
  relationships: {
    author: {
      data: { type: 'people', id: '9' },
      links: { self: '/articles/1/relationships/author' },
    },
  },
  links: { self: '/articles/1' },
  meta: { revision: 3 },
};

describe('validateJsonApiDocument', () => {
  it('accepts a valid single-resource document', () => {
    const document = {
      data: validArticle,
      included: [{ type: 'people', id: '9', attributes: { name: 'Ann' } }],
      links: { self: '/articles/1' },
      meta: { count: 1 },
      jsonapi: { version: '1.1' },
    };

    expect(validateJsonApiDocument(document)).toEqual([]);
  });

  it('accepts collection, null-data, meta-only and errors documents', () => {
    expect(validateJsonApiDocument({ data: [validArticle, { type: 'people', id: '9' }] })).toEqual([]);

    expect(validateJsonApiDocument({ data: null })).toEqual([]);

    expect(validateJsonApiDocument({ meta: { copyright: 'Elegantech' } })).toEqual([]);

    expect(validateJsonApiDocument({ errors: [{ status: '404', title: 'Not Found' }] })).toEqual([]);
  });

  it('rejects non-object documents', () => {
    expect(pathsOf(validateJsonApiDocument(null))).toEqual(['$']);

    expect(pathsOf(validateJsonApiDocument('data'))).toEqual(['$']);

    expect(pathsOf(validateJsonApiDocument([validArticle]))).toEqual(['$']);
  });

  it('requires at least one of data, errors or meta', () => {
    const issues = validateJsonApiDocument({});

    expect(pathsOf(issues)).toEqual(['$']);

    expect(issues[0].message).toContain('at least one of');
  });

  it('rejects data and errors coexisting', () => {
    const issues = validateJsonApiDocument({ data: null, errors: [{ status: '500' }] });

    expect(issues.some((issue) => issue.path === '$' && issue.message.includes('both'))).toBe(true);
  });

  it('rejects included without data', () => {
    expect(pathsOf(validateJsonApiDocument({ meta: {}, included: [] }))).toEqual(['$.included']);
  });

  it('flags unknown top-level members', () => {
    expect(pathsOf(validateJsonApiDocument({ data: null, extra: true }))).toEqual(['$.extra']);
  });

  it('validates resource objects inside data arrays with indexed paths', () => {
    const issues = validateJsonApiDocument({ data: [validArticle, { id: '2' }] });

    expect(pathsOf(issues)).toEqual(['$.data[1].type']);
  });

  it('rejects a non-array errors member', () => {
    expect(pathsOf(validateJsonApiDocument({ errors: { status: '500' } }))).toEqual(['$.errors']);
  });

  it('validates error objects inside errors with indexed paths', () => {
    expect(pathsOf(validateJsonApiDocument({ errors: [{ status: 404 }] }))).toEqual(['$.errors[0].status']);
  });

  it('validates included entries as resource objects', () => {
    const issues = validateJsonApiDocument({ data: null, included: [{ type: 'people' }] });

    expect(pathsOf(issues)).toEqual(['$.included[0].id']);
  });

  it('rejects a non-array included member', () => {
    expect(pathsOf(validateJsonApiDocument({ data: null, included: {} }))).toEqual(['$.included']);
  });

  it('validates top-level links, including version-dependent link object members', () => {
    const document = { data: null, links: { self: { href: '/articles', describedby: '/schema' } } };

    expect(validateJsonApiDocument(document)).toEqual([]);

    expect(pathsOf(validateJsonApiDocument(document, { version: '1.0' }))).toEqual(['$.links.self.describedby']);
  });

  it('rejects malformed link values and link objects without href', () => {
    const issues = validateJsonApiDocument({ data: null, links: { self: 42, related: { meta: {} } } });

    expect(pathsOf(issues)).toEqual(['$.links.self', '$.links.related.href']);
  });

  it('validates the jsonapi object', () => {
    expect(pathsOf(validateJsonApiDocument({ data: null, jsonapi: 'nope' }))).toEqual(['$.jsonapi']);

    expect(pathsOf(validateJsonApiDocument({ data: null, jsonapi: { version: 1.1 } }))).toEqual(['$.jsonapi.version']);
  });

  it('rejects a non-object meta member', () => {
    expect(pathsOf(validateJsonApiDocument({ meta: [] }))).toEqual(['$.meta']);
  });
});

describe('validateJsonApiResourceObject', () => {
  it('accepts a full resource object and a minimal one', () => {
    expect(validateJsonApiResourceObject(validArticle)).toEqual([]);

    expect(validateJsonApiResourceObject({ type: 'articles', id: '1' })).toEqual([]);
  });

  it('rejects non-objects', () => {
    expect(pathsOf(validateJsonApiResourceObject('article'))).toEqual(['$']);
  });

  it('requires a non-empty string type', () => {
    expect(pathsOf(validateJsonApiResourceObject({ id: '1' }))).toEqual(['$.type']);

    expect(pathsOf(validateJsonApiResourceObject({ type: '', id: '1' }))).toEqual(['$.type']);
  });

  it('requires id unless lid is present under JSON:API 1.1', () => {
    expect(pathsOf(validateJsonApiResourceObject({ type: 'articles' }))).toEqual(['$.id']);

    expect(validateJsonApiResourceObject({ type: 'articles', lid: 'local-1' })).toEqual([]);

    expect(pathsOf(validateJsonApiResourceObject({ type: 'articles', lid: 1 }))).toEqual(['$.lid', '$.id']);
  });

  it('rejects lid under JSON:API 1.0', () => {
    const issues = validateJsonApiResourceObject({ type: 'articles', lid: 'local-1' }, { version: '1.0' });

    expect(pathsOf(issues)).toEqual(['$.lid', '$.id']);
  });

  it('rejects a non-string id', () => {
    expect(pathsOf(validateJsonApiResourceObject({ type: 'articles', id: 1 }))).toEqual(['$.id']);
  });

  it('rejects id and type keys inside attributes', () => {
    const issues = validateJsonApiResourceObject({ type: 'articles', id: '1', attributes: { id: 'x', type: 'y' } });

    expect(pathsOf(issues)).toEqual(['$.attributes.id', '$.attributes.type']);
  });

  it('rejects attribute keys colliding with relationships', () => {
    const resource = {
      type: 'articles',
      id: '1',
      attributes: { author: 'Ann' },
      relationships: { author: { data: null } },
    };

    expect(pathsOf(validateJsonApiResourceObject(resource))).toEqual(['$.attributes.author']);
  });

  it('rejects non-object attributes, relationships and meta', () => {
    const resource = { type: 'articles', id: '1', attributes: [], relationships: 'x', meta: 4 };

    expect(pathsOf(validateJsonApiResourceObject(resource))).toEqual(['$.attributes', '$.relationships', '$.meta']);
  });

  it('requires relationships to carry at least one of links, data or meta', () => {
    const resource = { type: 'articles', id: '1', relationships: { author: {} } };

    expect(pathsOf(validateJsonApiResourceObject(resource))).toEqual(['$.relationships.author']);
  });

  it('validates relationship data as resource identifiers', () => {
    const resource = {
      type: 'articles',
      id: '1',
      relationships: {
        author: { data: { type: 'people' } },
        tags: { data: [{ type: 'tags', id: '1' }, { type: 'tags' }] },
      },
    };

    expect(pathsOf(validateJsonApiResourceObject(resource))).toEqual([
      '$.relationships.author.data.id',
      '$.relationships.tags.data[1].id',
    ]);
  });

  it('rejects a non-object relationship and malformed relationship data', () => {
    const resource = { type: 'articles', id: '1', relationships: { author: 7, tags: { data: 'x' } } };

    expect(pathsOf(validateJsonApiResourceObject(resource))).toEqual([
      '$.relationships.author',
      '$.relationships.tags.data',
    ]);
  });
});

describe('validateJsonApiResourceIdentifier', () => {
  it('accepts identifiers with id, and with lid under JSON:API 1.1', () => {
    expect(validateJsonApiResourceIdentifier({ type: 'people', id: '9' })).toEqual([]);

    expect(validateJsonApiResourceIdentifier({ type: 'people', id: '9', meta: { note: 'x' } })).toEqual([]);

    expect(validateJsonApiResourceIdentifier({ type: 'people', lid: 'local-9' })).toEqual([]);
  });

  it('rejects lid under JSON:API 1.0', () => {
    const issues = validateJsonApiResourceIdentifier({ type: 'people', lid: 'local-9' }, { version: '1.0' });

    expect(pathsOf(issues)).toEqual(['$.lid', '$.id']);
  });

  it('rejects non-objects and missing identification', () => {
    expect(pathsOf(validateJsonApiResourceIdentifier(null))).toEqual(['$']);

    expect(pathsOf(validateJsonApiResourceIdentifier({}))).toEqual(['$.type', '$.id']);
  });

  it('rejects attributes and relationships members', () => {
    const issues = validateJsonApiResourceIdentifier({ type: 'people', id: '9', attributes: {}, relationships: {} });

    expect(pathsOf(issues)).toEqual(['$.attributes', '$.relationships']);
  });
});

describe('validateJsonApiErrorObject', () => {
  it('accepts error objects with any spec member', () => {
    expect(validateJsonApiErrorObject({ status: '422', title: 'Invalid', source: { pointer: '/data' } })).toEqual([]);

    expect(validateJsonApiErrorObject({ source: { header: 'Authorization' } })).toEqual([]);

    expect(validateJsonApiErrorObject({ meta: { requestId: 'r-1' } })).toEqual([]);
  });

  it('rejects non-objects and empty objects', () => {
    expect(pathsOf(validateJsonApiErrorObject('boom'))).toEqual(['$']);

    const issues = validateJsonApiErrorObject({});

    expect(pathsOf(issues)).toEqual(['$']);

    expect(issues[0].message).toContain('at least one of');
  });

  it('requires status to be a string', () => {
    expect(pathsOf(validateJsonApiErrorObject({ status: 422 }))).toEqual(['$.status']);
  });

  it('restricts source to pointer, parameter and header', () => {
    expect(pathsOf(validateJsonApiErrorObject({ source: { field: 'name' } }))).toEqual(['$.source.field']);

    expect(pathsOf(validateJsonApiErrorObject({ source: '/data' }))).toEqual(['$.source']);
  });

  it('validates links and meta members', () => {
    expect(pathsOf(validateJsonApiErrorObject({ links: { about: 5 } }))).toEqual(['$.links.about']);

    expect(pathsOf(validateJsonApiErrorObject({ meta: 5 }))).toEqual(['$.meta']);
  });
});

describe('validateJsonApiContentType', () => {
  it('accepts the exact JSON:API media type, ignoring case and padding', () => {
    expect(validateJsonApiContentType('application/vnd.api+json')).toEqual([]);

    expect(validateJsonApiContentType('  Application/VND.API+JSON  ')).toEqual([]);
  });

  it('rejects a missing header', () => {
    const issues = validateJsonApiContentType();

    expect(pathsOf(issues)).toEqual(['content-type']);

    expect(issues[0].message).toContain('missing');
  });

  it('rejects other media types', () => {
    expect(pathsOf(validateJsonApiContentType('application/json'))).toEqual(['content-type']);
  });

  it('allows only ext and profile parameters under JSON:API 1.1', () => {
    expect(validateJsonApiContentType('application/vnd.api+json; ext="https://jsonapi.org/ext/atomic"')).toEqual([]);

    expect(validateJsonApiContentType('application/vnd.api+json; profile="https://example.com/last-modified"')).toEqual(
      []
    );

    const issues = validateJsonApiContentType('application/vnd.api+json; charset=utf-8');

    expect(pathsOf(issues)).toEqual(['content-type']);

    expect(issues[0].message).toContain('charset');
  });

  it('rejects any media type parameter under JSON:API 1.0', () => {
    const issues = validateJsonApiContentType('application/vnd.api+json; ext="x"', { version: '1.0' });

    expect(pathsOf(issues)).toEqual(['content-type']);

    expect(issues[0].message).toContain('1.0');
  });
});
