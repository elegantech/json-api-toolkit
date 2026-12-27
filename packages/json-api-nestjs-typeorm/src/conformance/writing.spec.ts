import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { IJsonApiResourceData } from '@elegantech/json-api-core';

import { ConformanceApi } from '../test-support/conformance-api.js';
import { ANA, BEN, MISSING_ID, NOBODY } from '../test-support/conformance-resources.js';
import { adapterUnavailable, HTTP_ADAPTERS } from '../test-support/http-adapters.js';

const MINIMAL = { prefer: 'return=minimal' };

/**
 * An id larger than an integer key can hold, which the database refuses instead of not finding.
 */
const TOO_LARGE_ID = '99999999999999';

const person = (id: string): object => ({ data: { type: 'people', id } });

const tags = (...tagIds: string[]): { data: object[] } => ({ data: tagIds.map((id) => ({ type: 'tags', id })) });

const comments = (...commentIds: string[]): { data: object[] } => ({
  data: commentIds.map((id) => ({ type: 'comments', id })),
});

const create = (members: Record<string, unknown> = {}): object => ({
  data: { type: 'articles', attributes: { title: 'Chamber Music' }, ...members },
});

const update = (members: Record<string, unknown>): object => ({ data: { type: 'articles', id: '1', ...members } });

// Each block is named after the section of the specification it checks: https://jsonapi.org/format/1.1/#<section>.
// A rule the server does not meet yet is marked with `it.fails` and the issue that tracks it.
describe('JSON:API 1.1 conformance: creating, updating and deleting', () => {
  for (const adapter of HTTP_ADAPTERS) {
    describe.skipIf(adapterUnavailable(adapter))(`on ${adapter}`, () => {
      const api = new ConformanceApi(adapter);

      beforeAll(() => api.start());

      beforeEach(() => api.reset());

      afterAll(() => api.stop());

      const readArticle = async (id: string, include = 'author,tags'): Promise<IJsonApiResourceData> => {
        const { body } = await api.get(`/articles/${id}?include=${include}`);

        return body.data as IJsonApiResourceData;
      };

      const readTags = async (id: string): Promise<string[]> => {
        const { body } = await api.get(`/articles/${id}/relationships/tags`);

        return (body.data as { id: string }[]).map((tag) => tag.id);
      };

      const countArticles = async (): Promise<number> => {
        const { body } = await api.get('/articles');

        return (body.data as unknown[]).length;
      };

      describe('crud', () => {
        it('creates nothing when one of the related resources does not exist', async () => {
          await api.post('/articles', create({ relationships: { author: person(NOBODY) } }));

          await expect(countArticles()).resolves.toBe(3);
        });

        it('updates nothing when one of the related resources does not exist', async () => {
          const attributes = { title: 'Changed' };

          await api.patch('/articles/1', update({ attributes, relationships: { tags: tags('3', MISSING_ID) } }));

          await expect(readArticle('1')).resolves.toMatchObject({ attributes: { title: 'Ulysses' } });

          await expect(readTags('1')).resolves.toEqual(['1', '2']);
        });

        it('adds no member to a relationship when one of them does not exist', async () => {
          await api.post('/articles/1/relationships/tags', tags('3', MISSING_ID));

          await expect(readTags('1')).resolves.toEqual(['1', '2']);
        });
      });

      describe('crud-creating', () => {
        it('creates a resource with its relationships', async () => {
          const relationships = { author: person(BEN), tags: tags('3') };

          const { body } = await api.post('/articles', create({ relationships }));

          await expect(readArticle(body.data.id as string)).resolves.toMatchObject({
            attributes: { title: 'Chamber Music' },
            relationships,
          });
        });

        it('refuses a document without a resource', async () => {
          const { status } = await api.post('/articles', { meta: {} });

          expect(status).toBe(422);
        });

        it('refuses a resource without a type (#42)', async () => {
          const { status } = await api.post('/articles', create({ type: undefined }));

          expect(status).toBe(422);
        });
      });

      describe('crud-creating-client-ids', () => {
        it('answers 403 to an id the client generated', async () => {
          const { status, body } = await api.post('/articles', create({ id: '77' }));

          expect(status).toBe(403);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/id' } }]);
        });
      });

      describe('crud-creating-responses-201', () => {
        it('answers with the resource and the id it was given', async () => {
          const { status, body } = await api.post('/articles', create());

          expect(status).toBe(201);

          expect(body.data).toMatchObject({ type: 'articles', id: '4', attributes: { title: 'Chamber Music' } });
        });

        it.fails('answers with the resource whatever the client prefers (#56)', async () => {
          const { status, body } = await api.post('/articles', create(), MINIMAL);

          expect(status).toBe(201);

          expect(body.data).toMatchObject({ type: 'articles', id: '4' });
        });

        it.fails('says where the resource is (#57)', async () => {
          const { headers } = await api.post('/articles', create());

          expect(headers).toMatchObject({ location: expect.stringMatching(/\/articles\/4$/u) });
        });
      });

      describe('crud-creating-responses-404', () => {
        it('answers 404 when a to-one relationship names a resource that does not exist (#44)', async () => {
          const { status, body } = await api.post('/articles', create({ relationships: { author: person(NOBODY) } }));

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/relationships/author/data/id' } }]);
        });

        it('answers 404 when a to-many relationship names one that does not exist (#44)', async () => {
          const { status, body } = await api.post(
            '/articles',
            create({ relationships: { tags: tags('1', MISSING_ID) } })
          );

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/relationships/tags/data/1/id' } }]);
        });

        it('answers 404 when a one-to-many relationship names one that does not exist (#105)', async () => {
          const { status, body } = await api.post(
            '/articles',
            create({ relationships: { comments: comments('1', MISSING_ID) } })
          );

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/relationships/comments/data/1/id' } }]);
        });

        it('answers 404 when a relationship names an id too large for the key (#101)', async () => {
          const { status, body } = await api.post(
            '/articles',
            create({ relationships: { tags: tags('1', TOO_LARGE_ID) } })
          );

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/relationships/tags/data/1/id' } }]);
        });
      });

      describe('crud-creating-responses-409', () => {
        it('answers 409 to a type the collection does not hold (#42)', async () => {
          const { status, body } = await api.post('/articles', create({ type: 'people' }));

          expect(status).toBe(409);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/type' } }]);
        });
      });

      describe('crud-updating', () => {
        it('refuses a resource without a type (#42)', async () => {
          const { status } = await api.patch('/articles/1', update({ type: undefined }));

          expect(status).toBe(422);
        });

        it('refuses a resource without an id (#42)', async () => {
          const { status } = await api.patch('/articles/1', update({ id: undefined }));

          expect(status).toBe(422);
        });
      });

      describe('crud-updating-resource-attributes', () => {
        it('leaves the attributes the document omits as they were', async () => {
          await api.patch('/articles/1', update({ attributes: { title: 'Changed' } }));

          await expect(readArticle('1')).resolves.toMatchObject({ attributes: { title: 'Changed', views: 10 } });
        });
      });

      describe('crud-updating-resource-relationships', () => {
        it('leaves the relationships the document omits as they were', async () => {
          await api.patch('/articles/1', update({ relationships: { author: person(BEN) } }));

          await expect(readArticle('1')).resolves.toMatchObject({
            relationships: { author: person(BEN), editor: person(BEN), tags: tags('1', '2') },
          });
        });

        it('empties a to-one relationship with null', async () => {
          const { status } = await api.patch('/articles/1', update({ relationships: { author: { data: null } } }));

          expect(status).toBe(200);

          const { body } = await api.get('/articles?filter[author.id][isnull]=true');

          expect((body.data as { id: string }[]).map(({ id }) => id)).toContain('1');
        });

        it('replaces every member of a to-many relationship', async () => {
          const { status } = await api.patch('/articles/1', update({ relationships: { tags: tags('2', '3') } }));

          expect(status).toBe(200);

          await expect(readTags('1')).resolves.toEqual(['2', '3']);
        });
      });

      describe('crud-updating-responses-200', () => {
        it('answers with the resource, including what the server changed', async () => {
          const before = await readArticle('1');

          const { status, body } = await api.patch('/articles/1', update({ attributes: { title: 'Changed' } }));

          expect(status).toBe(200);

          expect(body.data.attributes.title).toBe('Changed');

          expect(body.data.attributes.updatedAt).not.toBe(before.attributes?.['updatedAt']);
        });

        it.fails('answers with the resource whatever the client prefers (#56)', async () => {
          const { status } = await api.patch('/articles/1', update({ attributes: { title: 'Changed' } }), MINIMAL);

          expect(status).toBe(200);
        });
      });

      describe('crud-updating-relationship-responses-403', () => {
        it.fails('answers 403 to an attribute clients cannot change (#46)', async () => {
          const attributes = { createdAt: '2026-01-01T00:00:00.000Z' };

          const { status } = await api.patch('/articles/1', update({ attributes }));

          expect(status).toBe(403);
        });

        it.fails('answers 403 to a relationship clients cannot change (#46)', async () => {
          const { status } = await api.patch('/articles/1', update({ relationships: { editor: person(ANA) } }));

          expect(status).toBe(403);
        });
      });

      describe('crud-updating-responses-404', () => {
        it('answers 404 to an update of a resource that does not exist', async () => {
          const { status } = await api.patch(
            `/articles/${MISSING_ID}`,
            update({ id: MISSING_ID, attributes: { title: 'Changed' } })
          );

          expect(status).toBe(404);
        });

        it('answers 404 to an update of an id larger than the key can hold (#64)', async () => {
          const id = '99999999999999';

          const { status } = await api.patch(`/articles/${id}`, update({ id, attributes: { title: 'Changed' } }));

          expect(status).toBe(404);
        });

        it('answers 404 when a to-one relationship names a resource that does not exist (#44)', async () => {
          const { status, body } = await api.patch(
            '/articles/1',
            update({ relationships: { author: person(NOBODY) } })
          );

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/relationships/author/data/id' } }]);
        });

        it('answers 404 when a to-many relationship names one that does not exist (#44)', async () => {
          const { status, body } = await api.patch(
            '/articles/1',
            update({ relationships: { tags: tags(MISSING_ID) } })
          );

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/relationships/tags/data/0/id' } }]);
        });

        it('answers 404 when a one-to-many relationship names one that does not exist (#105)', async () => {
          const { status, body } = await api.patch(
            '/articles/1',
            update({ attributes: { title: 'Changed' }, relationships: { comments: comments(MISSING_ID) } })
          );

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/relationships/comments/data/0/id' } }]);

          const article = await readArticle('1', 'comments');

          expect(article.attributes).toMatchObject({ title: 'Ulysses' });

          expect(article.relationships?.comments?.data).toHaveLength(2);
        });

        it('answers 404 when a relationship names an id too large for the key (#101)', async () => {
          const { status, body } = await api.patch(
            '/articles/1',
            update({ relationships: { tags: tags(TOO_LARGE_ID) } })
          );

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/relationships/tags/data/0/id' } }]);
        });
      });

      describe('crud-updating-responses-409', () => {
        it('answers 409 to a type that is not the one of the endpoint (#42)', async () => {
          const { status, body } = await api.patch('/articles/1', update({ type: 'people' }));

          expect(status).toBe(409);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/type' } }]);
        });

        it('answers 409 to an id that is not the one of the endpoint (#42)', async () => {
          const { status, body } = await api.patch('/articles/1', update({ id: '2' }));

          expect(status).toBe(409);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/id' } }]);
        });
      });

      describe('crud-updating-to-many-relationships', () => {
        it('replaces every member with PATCH, or clears them with an empty array', async () => {
          const replaced = await api.patch('/articles/1/relationships/tags', tags('2', '3'));

          expect(replaced.status).toBe(204);

          await expect(readTags('1')).resolves.toEqual(['2', '3']);

          const cleared = await api.patch('/articles/1/relationships/tags', tags());

          expect(cleared.status).toBe(204);

          await expect(readTags('1')).resolves.toEqual([]);
        });

        it('adds the members of a POST', async () => {
          const { status } = await api.post('/articles/1/relationships/tags', tags('3'));

          expect(status).toBe(204);

          await expect(readTags('1')).resolves.toEqual(['1', '2', '3']);
        });

        it('adds the ones that are missing when others are already there (#45)', async () => {
          const { status } = await api.post('/articles/1/relationships/tags', tags('1', '3'));

          expect(status).toBe(204);

          await expect(readTags('1')).resolves.toEqual(['1', '2', '3']);
        });

        it('removes the members of a DELETE, also when some are already missing', async () => {
          const { status } = await api.delete('/articles/1/relationships/tags', tags('1', '3'));

          expect(status).toBe(204);

          await expect(readTags('1')).resolves.toEqual(['2']);
        });

        it('answers an error when a member to set does not exist (#44)', async () => {
          const { status, body } = await api.patch('/articles/1/relationships/tags', tags(MISSING_ID));

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/0/id' } }]);
        });

        it('keeps the members of a PATCH it refuses (#96)', async () => {
          const { status } = await api.patch('/articles/1/relationships/tags', tags('3', MISSING_ID));

          expect(status).toBe(404);

          await expect(readTags('1')).resolves.toEqual(['1', '2']);
        });

        it('answers an error when a member to add does not exist (#44)', async () => {
          const { status, body } = await api.post('/articles/1/relationships/tags', tags(MISSING_ID));

          expect(status).toBe(404);

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/0/id' } }]);
        });

        it('answers an error when a member to set or add has an id too large for the key (#101)', async () => {
          for (const method of ['patch', 'post'] as const) {
            const { status, body } = await api[method]('/articles/1/relationships/tags', tags('3', TOO_LARGE_ID));

            expect(status).toBe(404);

            expect(body.errors).toMatchObject([{ source: { pointer: '/data/1/id' } }]);
          }

          await expect(readTags('1')).resolves.toEqual(['1', '2']);
        });

        it('takes a member to remove as missing when its id is too large for the key (#101)', async () => {
          const { status } = await api.delete('/articles/1/relationships/tags', tags('1', TOO_LARGE_ID));

          expect(status).toBe(204);

          await expect(readTags('1')).resolves.toEqual(['2']);
        });
      });

      describe('crud-deleting-responses', () => {
        it('answers 204 with no document, and the resource is gone', async () => {
          const { status, text } = await api.delete('/articles/2');

          expect(status).toBe(204);

          expect(text).toBe('');

          const { status: statusAfter } = await api.get('/articles/2');

          expect(statusAfter).toBe(404);
        });

        it('answers 404 to a delete of an id no resource could have (#64)', async () => {
          for (const id of ['first', '99999999999999']) {
            const { status } = await api.delete(`/articles/${id}`);

            expect(status).toBe(404);
          }
        });

        it('answers 404 to a delete of a resource that does not exist', async () => {
          const { status } = await api.delete(`/articles/${MISSING_ID}`);

          expect(status).toBe(404);
        });
      });
    });
  }
});
