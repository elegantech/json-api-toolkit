import { describe, expect, it } from 'vitest';

import { jsonApiMatchers } from './matchers.js';

const validDocument = {
  data: { type: 'articles', id: '1', attributes: { title: 'JSON:API' } },
  meta: { count: 1 },
};

describe('toBeJsonApiDocument', () => {
  it('passes on valid documents and provides a negation message', () => {
    const result = jsonApiMatchers.toBeJsonApiDocument(validDocument);

    expect(result.pass).toBe(true);

    expect(result.message()).toBe('expected value not to be a valid JSON:API document');
  });

  it('fails on invalid documents listing the issues', () => {
    const result = jsonApiMatchers.toBeJsonApiDocument({});

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('expected value to be a valid JSON:API document:');

    expect(result.message()).toContain('$: must contain at least one of `data`, `errors` or `meta`');
  });

  it('honours the version option', () => {
    const clientGenerated = { data: { type: 'articles', lid: 'local-1' } };

    expect(jsonApiMatchers.toBeJsonApiDocument(clientGenerated).pass).toBe(true);

    expect(jsonApiMatchers.toBeJsonApiDocument(clientGenerated, { version: '1.0' }).pass).toBe(false);
  });
});

describe('toBeJsonApiResourceObject', () => {
  it('passes and fails with issue-bearing messages', () => {
    expect(jsonApiMatchers.toBeJsonApiResourceObject({ type: 'articles', id: '1' }).pass).toBe(true);

    const result = jsonApiMatchers.toBeJsonApiResourceObject({ type: '' });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.type: must be a non-empty string');
  });
});

describe('toBeJsonApiResourceIdentifier', () => {
  it('passes for identifiers and rejects resource objects', () => {
    expect(jsonApiMatchers.toBeJsonApiResourceIdentifier({ type: 'people', id: '9' }).pass).toBe(true);

    const result = jsonApiMatchers.toBeJsonApiResourceIdentifier({ type: 'people', id: '9', attributes: {} });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.attributes: must not be present on a resource identifier object');
  });
});

describe('toHaveJsonApiErrors', () => {
  const envelope = {
    errors: [
      { status: '422', title: 'Invalid', source: { pointer: '/data/attributes/title' } },
      { status: '422', title: 'Invalid', source: { pointer: '/data/attributes/body' } },
    ],
  };

  it('passes on a valid error envelope', () => {
    expect(jsonApiMatchers.toHaveJsonApiErrors(envelope).pass).toBe(true);
  });

  it('fails on non-envelopes, empty arrays and invalid error objects', () => {
    expect(jsonApiMatchers.toHaveJsonApiErrors('nope').pass).toBe(false);

    expect(jsonApiMatchers.toHaveJsonApiErrors({ data: null }).pass).toBe(false);

    expect(jsonApiMatchers.toHaveJsonApiErrors({ errors: [] }).pass).toBe(false);

    const result = jsonApiMatchers.toHaveJsonApiErrors({ errors: [{ status: 422 }] });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.errors[0].status: must be a string');
  });

  it('subset-matches each expected partial against at least one actual error', () => {
    expect(
      jsonApiMatchers.toHaveJsonApiErrors(envelope, [
        { status: '422' },
        { source: { pointer: '/data/attributes/body' } },
      ]).pass
    ).toBe(true);

    const result = jsonApiMatchers.toHaveJsonApiErrors(envelope, [{ source: { pointer: '/data/attributes/missing' } }]);

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('must contain an error matching expected[0]');
  });
});

describe('toHaveJsonApiContentType', () => {
  it('accepts header strings and header-bearing objects', () => {
    expect(jsonApiMatchers.toHaveJsonApiContentType('application/vnd.api+json').pass).toBe(true);

    expect(
      jsonApiMatchers.toHaveJsonApiContentType({ headers: { 'content-type': 'application/vnd.api+json' } }).pass
    ).toBe(true);

    expect(
      jsonApiMatchers.toHaveJsonApiContentType({ headers: { 'Content-Type': 'application/vnd.api+json' } }).pass
    ).toBe(true);
  });

  it('fails on missing or non-JSON:API content types and honours the version option', () => {
    expect(jsonApiMatchers.toHaveJsonApiContentType({ headers: {} }).pass).toBe(false);

    expect(jsonApiMatchers.toHaveJsonApiContentType('application/json').pass).toBe(false);

    const parameterized = 'application/vnd.api+json; ext="x"';

    expect(jsonApiMatchers.toHaveJsonApiContentType(parameterized).pass).toBe(true);

    expect(jsonApiMatchers.toHaveJsonApiContentType(parameterized, { version: '1.0' }).pass).toBe(false);
  });
});

describe('toHavePaginationLinks', () => {
  const paginated = {
    data: [],
    links: {
      first: '/articles?page[number]=1',
      last: { href: '/articles?page[number]=5' },
      prev: null,
      next: '/articles?page[number]=2',
    },
  };

  it('requires at least one pagination link when no expectation is given', () => {
    expect(jsonApiMatchers.toHavePaginationLinks(paginated).pass).toBe(true);

    expect(jsonApiMatchers.toHavePaginationLinks({ data: [], links: { self: '/articles' } }).pass).toBe(false);

    expect(jsonApiMatchers.toHavePaginationLinks({ data: [] }).pass).toBe(false);

    expect(jsonApiMatchers.toHavePaginationLinks('nope').pass).toBe(false);
  });

  it('checks presence, nullness and exact URLs per expectation', () => {
    expect(
      jsonApiMatchers.toHavePaginationLinks(paginated, {
        first: true,
        prev: null,
        next: '/articles?page[number]=2',
        last: '/articles?page[number]=5',
      }).pass
    ).toBe(true);

    expect(jsonApiMatchers.toHavePaginationLinks(paginated, { prev: true }).pass).toBe(false);

    expect(jsonApiMatchers.toHavePaginationLinks(paginated, { next: null }).pass).toBe(false);

    const result = jsonApiMatchers.toHavePaginationLinks(paginated, { next: '/articles?page[number]=3' });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.links.next: must equal `/articles?page[number]=3`');
  });

  it('flags expected links that are missing entirely', () => {
    const result = jsonApiMatchers.toHavePaginationLinks({ data: [], links: { first: '/a' } }, { next: true });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.links.next: is missing');
  });

  it('validates present pagination links as link values', () => {
    const result = jsonApiMatchers.toHavePaginationLinks({ data: [], links: { next: 42 } });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.links.next: must be a string, null or a link object');
  });
});
