import '@elegantech/json-api-testing/vitest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ConformanceApi } from '../test-support/conformance-api.js';
import { adapterUnavailable, HTTP_ADAPTERS } from '../test-support/http-adapters.js';

const JSON_API = 'application/vnd.api+json';

const invalid = (attributes: Record<string, unknown>): object => ({ data: { type: 'articles', attributes } });

// Each block is named after the section of the specification it checks: https://jsonapi.org/format/1.1/#<section>.
// A rule the server does not meet yet is marked with `it.fails` and the issue that tracks it.
describe('JSON:API 1.1 conformance: errors', () => {
  for (const adapter of HTTP_ADAPTERS) {
    describe.skipIf(adapterUnavailable(adapter))(`on ${adapter}`, () => {
      const api = new ConformanceApi(adapter);

      beforeAll(() => api.start());

      beforeEach(() => api.reset());

      afterAll(() => api.stop());

      describe('error-objects', () => {
        it.each([
          ['400', 'a parameter that names nothing', () => api.get('/articles?sort=nothing')],
          ['404', 'a resource that does not exist', () => api.get('/articles/999')],
          ['404', 'a path that does not exist', () => api.get('/nothing')],
          ['405', 'a method the path does not have', () => api.delete('/articles')],
          ['406', 'an Accept it cannot satisfy', () => api.get('/articles', { accept: 'text/html' })],
          [
            '415',
            'a document of another media type',
            () => api.post('/articles', invalid({}), { contentType: 'application/json' }),
          ],
          ['422', 'an invalid attribute', () => api.post('/articles', invalid({ title: 7 }))],
        ])('answers %s to %s with an array of valid errors', async (status, _case, send) => {
          const response = await send();

          expect(response.status).toBe(Number(status));

          expect(response.headers['content-type']).toContain(JSON_API);

          expect(response.body).toBeJsonApiDocument();

          expect(response.body).toHaveJsonApiErrors([{ status }]);
        });

        it('points at the member that caused the error', async () => {
          const { body } = await api.post('/articles', invalid({ title: 7 }));

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/attributes/title' } }]);
        });

        it.fails('points at the closest parent of a member that is missing (#59)', async () => {
          const { body } = await api.post('/articles', invalid({ views: 1 }));

          expect(body.errors).toMatchObject([{ source: { pointer: '/data/attributes' } }]);
        });

        it.fails('names a query parameter the way the client wrote it (#59)', async () => {
          const { body } = await api.get('/articles?page[number]=0');

          expect(body.errors).toMatchObject([{ source: { parameter: 'page[number]' } }]);
        });

        it.fails('does not report a segment of the path as a query parameter (#59)', async () => {
          const { body } = await api.get('/articles/first/author');

          expect(body.errors).toHaveLength(1);

          expect(body.errors[0]).not.toHaveProperty('source.parameter');
        });
      });

      describe('errors-processing', () => {
        it.fails('answers 400 to problems that have different statuses (#46)', async () => {
          const attributes = { createdAt: '2026-01-01T00:00:00.000Z', nothing: true };

          const { status } = await api.patch('/articles/1', { data: { type: 'articles', id: '1', attributes } });

          expect(status).toBe(400);
        });
      });
    });
  }
});
