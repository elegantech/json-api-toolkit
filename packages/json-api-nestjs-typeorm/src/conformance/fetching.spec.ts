import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { IJsonApiResourceData } from '@elegantech/json-api-core';

import { ConformanceApi } from '../test-support/conformance-api.js';
import { ANA, BEN, MISSING_ID } from '../test-support/conformance-resources.js';
import { adapterUnavailable, HTTP_ADAPTERS } from '../test-support/http-adapters.js';

const identifiers = (resources: unknown): string[] =>
  ((resources ?? []) as IJsonApiResourceData[]).map(({ type, id }) => `${type}:${id}`);

const ids = (resources: unknown): string[] => (resources as IJsonApiResourceData[]).map(({ id }) => id);

// Each block is named after the section of the specification it checks: https://jsonapi.org/format/1.1/#<section>.
// A rule the server does not meet yet is marked with `it.fails` and the issue that tracks it.
describe('JSON:API 1.1 conformance: fetching data', () => {
  for (const adapter of HTTP_ADAPTERS) {
    describe.skipIf(adapterUnavailable(adapter))(`on ${adapter}`, () => {
      const api = new ConformanceApi(adapter);

      beforeAll(() => api.start());

      beforeEach(() => api.reset());

      afterAll(() => api.stop());

      describe('fetching-resources', () => {
        it('serves the URL of a self link', async () => {
          const { body } = await api.get('/articles?sort=title&page[size]=2&include=author');

          const { status, body: linked } = await api.get(body.links.self as string);

          expect(status).toBe(200);

          expect(linked).toEqual(body);
        });
      });

      describe('fetching-resources-responses-200', () => {
        it('answers with the resource', async () => {
          const { status, body } = await api.get('/articles/1');

          expect(status).toBe(200);

          expect(body.data).toMatchObject({ type: 'articles', id: '1', attributes: { title: 'Ulysses' } });
        });

        it('answers with the collection', async () => {
          const { status, body } = await api.get('/articles');

          expect(status).toBe(200);

          expect(identifiers(body.data)).toEqual(expect.arrayContaining(['articles:1', 'articles:2', 'articles:3']));
        });

        it('answers with an empty array when the collection has no resources', async () => {
          const { status, body } = await api.get('/articles?filter[title]=none');

          expect(status).toBe(200);

          expect(body.data).toEqual([]);
        });

        it('answers with the resource a to-one relationship points at', async () => {
          const { status, body } = await api.get('/articles/1/author');

          expect(status).toBe(200);

          expect(body.data).toMatchObject({ type: 'people', id: ANA });
        });

        it('answers with null when a to-one relationship is empty', async () => {
          const { status, body } = await api.get('/articles/2/author');

          expect(status).toBe(200);

          expect(body).toEqual({ jsonapi: { version: '1.1' }, data: null, links: { self: '/articles/2/author' } });
        });

        it('answers with the resource whatever the client prefers', async () => {
          const { status, body } = await api.get('/articles/1', { prefer: 'return=minimal' });

          expect(status).toBe(200);

          expect(body.data).toMatchObject({ type: 'articles', id: '1' });
        });
      });

      describe('fetching-resources-responses-404', () => {
        it('answers 404 for a resource that does not exist', async () => {
          const { status } = await api.get(`/articles/${MISSING_ID}`);

          expect(status).toBe(404);
        });

        it('answers 404 for an id no resource could have (#64)', async () => {
          const { status, body } = await api.get('/articles/first');

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ code: 'json-api/INVALID_RESOURCE_ID' }]);
        });

        it('answers 404 for an id larger than the key can hold (#64)', async () => {
          const { status } = await api.get('/articles/99999999999999');

          expect(status).toBe(404);
        });
      });

      describe('fetching-relationships-responses-200', () => {
        it('answers with the linkage and nothing else of the related resources', async () => {
          const { status, body } = await api.get('/articles/1/relationships/tags');

          expect(status).toBe(200);

          expect(body.data).toEqual([
            { type: 'tags', id: '1' },
            { type: 'tags', id: '2' },
          ]);
        });

        it('answers with an empty array when the relationship is empty', async () => {
          const { status, body } = await api.get('/articles/2/relationships/tags');

          expect(status).toBe(200);

          expect(body.data).toEqual([]);
        });
      });

      describe('fetching-relationships-responses-404', () => {
        it('answers 404 for a relationship of a resource that does not exist', async () => {
          const { status } = await api.get(`/articles/${MISSING_ID}/relationships/tags`);

          expect(status).toBe(404);
        });

        it('answers 404 for a relationship of an id no resource could have (#64)', async () => {
          for (const id of ['first', '99999999999999']) {
            const { status } = await api.get(`/articles/${id}/relationships/tags`);

            expect(status).toBe(404);
          }
        });

        it('answers 404 for a relationship the resource does not have', async () => {
          const { status } = await api.get('/articles/1/relationships/nothing');

          expect(status).toBe(404);
        });
      });

      describe('fetching-includes', () => {
        it('includes the resources of the path, and no other', async () => {
          const { body } = await api.get('/articles/1?include=tags');

          expect(identifiers(body.included)).toEqual(['tags:1', 'tags:2']);
        });

        it('includes the resources of every segment of a path', async () => {
          const { body } = await api.get('/articles/1?include=author.avatar');

          expect(identifiers(body.included)).toEqual([`people:${ANA}`, 'images:1']);
        });

        it('has an empty included member when the relationships are empty', async () => {
          const { body } = await api.get('/articles/2?include=author');

          expect(body.included).toEqual([]);
        });

        it('includes nothing when the parameter is empty', async () => {
          const { body } = await api.get('/comments/1?include=');

          expect(body.included).toEqual([]);
        });

        it('leaves out a related resource it loaded without being asked', async () => {
          const { body } = await api.get('/articles/1?include=comments');

          expect(identifiers(body.included)).toEqual(['comments:1', 'comments:2']);
        });

        it('completes a resource that two paths reach', async () => {
          const { body } = await api.get('/articles/1?include=author,comments.author.avatar');

          expect(identifiers(body.included)).toContain('images:1');
        });

        it('follows a path that returns to the type it started from', async () => {
          const { body } = await api.get('/articles/1?include=author.articles');

          expect(identifiers(body.included)).toContain('articles:3');
        });

        it('follows a relationship between resources of one type', async () => {
          const { body } = await api.get('/categories/2?include=parent');

          expect(identifiers(body.included)).toEqual(['categories:1']);
        });

        it('answers 400 to a path it cannot identify', async () => {
          const { status, body } = await api.get('/articles/1?include=author.nothing');

          expect(status).toBe(400);

          expect(body.errors).toMatchObject([{ source: { parameter: 'include' } }]);
        });

        it('answers 400 to a path longer than it supports', async () => {
          const { status, body } = await api.get('/categories/2?include=parent.parent.parent.parent');

          expect(status).toBe(400);

          expect(body.errors).toMatchObject([{ source: { parameter: 'include' } }]);
        });

        it('answers 400 where it is not supported', async () => {
          const { status } = await api.get('/articles/1/relationships/tags?include=tags');

          expect(status).toBe(400);
        });
      });

      describe('fetching-sparse-fieldsets', () => {
        it('serves only the requested attributes, per type', async () => {
          const { body } = await api.get('/articles/1?include=author&fields[articles]=title&fields[people]=name');

          expect(body.data.attributes).toEqual({ title: 'Ulysses' });

          expect(body.included[0].attributes).toEqual({ name: 'Ana' });
        });

        it('serves no fields for an empty fieldset', async () => {
          const { body } = await api.get('/articles/1?fields[articles]=');

          expect(body.data).toEqual({ type: 'articles', id: '1' });
        });

        it('leaves out the relationships it does not name', async () => {
          const { body } = await api.get('/articles/1?include=author&fields[articles]=title');

          expect(body.data).not.toHaveProperty('relationships');
        });

        it('leaves them out of included resources too', async () => {
          const { body } = await api.get('/articles/1?include=author.avatar&fields[people]=name');

          expect(body.included[0]).toEqual({ type: 'people', id: ANA, attributes: { name: 'Ana' } });
        });

        it('includes a resource whose relationship it leaves out', async () => {
          const { body } = await api.get(
            '/articles/1?include=author.avatar&fields[articles]=title&fields[people]=name'
          );

          expect(identifiers(body.included)).toEqual([`people:${ANA}`, 'images:1']);
        });

        it('serves the relationships it names', async () => {
          const { body } = await api.get('/articles/1?fields[articles]=title,editor');

          expect(body.data.relationships).toMatchObject({ editor: { data: { type: 'people', id: BEN } } });
        });
      });

      describe('fetching-sorting', () => {
        it('sorts in ascending order, and in descending order after a minus sign', async () => {
          const ascending = await api.get('/articles?sort=title');

          expect(ids(ascending.body.data)).toEqual(['2', '3', '1']);

          const descending = await api.get('/articles?sort=-title');

          expect(ids(descending.body.data)).toEqual(['1', '3', '2']);
        });

        it('applies several fields in the order they are written', async () => {
          const { body } = await api.get('/articles?sort=views,-title');

          expect(ids(body.data)).toEqual(['1', '3', '2']);
        });

        it('answers 400 to a field it cannot sort by', async () => {
          const { status, body } = await api.get('/articles?sort=nothing');

          expect(status).toBe(400);

          expect(body.errors).toMatchObject([{ source: { parameter: 'sort' } }]);
        });

        it('answers 400 where it is not supported', async () => {
          const { status } = await api.get('/articles/1?sort=title');

          expect(status).toBe(400);
        });
      });

      describe('fetching-pagination', () => {
        it('links the other pages, with null for the ones that do not exist', async () => {
          const { body } = await api.get('/articles?sort=id&page[size]=2');

          expect(body.links).toMatchObject({
            first: expect.any(String),
            last: expect.any(String),
            next: expect.any(String),
            prev: null,
          });
        });

        it('keeps the order of the collection across its pages', async () => {
          const first = await api.get('/articles?sort=-title&page[size]=2');

          expect(ids(first.body.data)).toEqual(['1', '3']);

          const next = await api.get(first.body.links.next as string);

          expect(ids(next.body.data)).toEqual(['2']);

          expect(next.body.links.next).toBeNull();
        });
      });

      describe('appendix-query-details-square-brackets', () => {
        it('reads percent-encoded brackets and literal ones alike', async () => {
          const literal = await api.get('/articles?sort=id&page[size]=1&page[number]=2');

          const encoded = await api.get('/articles?sort=id&page%5Bsize%5D=1&page%5Bnumber%5D=2');

          expect(ids(literal.body.data)).toEqual(['2']);

          expect(encoded.body.data).toEqual(literal.body.data);
        });
      });

      describe('query-parameters-families', () => {
        it('filters with names the specification allows', async () => {
          const { status, body } = await api.get('/articles?filter[views][gte]=20');

          expect(status).toBe(200);

          expect(ids(body.data)).toEqual(['2']);
        });

        it('filters with a relationship path, whose names are separated by dots', async () => {
          const { status, body } = await api.get('/articles?sort=id&filter[author.name]=Ana');

          expect(status).toBe(200);

          expect(ids(body.data)).toEqual(['1', '3']);
        });

        it('answers 400 to a name with a reserved character', async () => {
          const { status, body } = await api.get('/articles?filter[views][$gte]=20');

          expect(status).toBe(400);

          expect(body.errors).toMatchObject([{ source: { parameter: 'filter[views][$gte]' } }]);
        });

        it('answers 400 to a name that does not start and end with an allowed character', async () => {
          const { status } = await api.get('/articles?filter[_]=20');

          expect(status).toBe(400);
        });
      });

      describe('query-parameters-custom', () => {
        it('answers 400 to a parameter it does not know', async () => {
          const { status, body } = await api.get('/articles?foo=1');

          expect(status).toBe(400);

          expect(body.errors).toMatchObject([{ status: '400', source: { parameter: 'foo' } }]);
        });

        it('answers 400 to it on a relationship too', async () => {
          const { status, body } = await api.get('/articles/1/relationships/tags?foo=1');

          expect(status).toBe(400);

          expect(body.errors).toMatchObject([{ status: '400', source: { parameter: 'foo' } }]);
        });
      });
    });
  }
});
