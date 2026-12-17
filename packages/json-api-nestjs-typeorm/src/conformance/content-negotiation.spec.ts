import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ConformanceApi } from '../test-support/conformance-api.js';
import { adapterUnavailable, HTTP_ADAPTERS } from '../test-support/http-adapters.js';

const JSON_API = 'application/vnd.api+json';

const UNSUPPORTED_EXTENSION = `${JSON_API}; ext="https://example.com/ext"`;

const UNKNOWN_PROFILE = `${JSON_API}; profile="https://example.com/profile"`;

const WITH_CHARSET = `${JSON_API}; charset=utf-8`;

const ARTICLE = { data: { type: 'articles', attributes: { title: 'Chamber Music' } } };

// Each block is named after the section of the specification it checks: https://jsonapi.org/format/1.1/#<section>.
// A rule the server does not meet yet is marked with `it.fails` and the issue that tracks it.
describe('JSON:API 1.1 conformance: content negotiation', () => {
  for (const adapter of HTTP_ADAPTERS) {
    describe.skipIf(adapterUnavailable(adapter))(`on ${adapter}`, () => {
      const api = new ConformanceApi(adapter);

      // Express adds a charset to every string body it sends.
      const itFailsOnExpress = adapter === 'express' ? it.fails : it;

      beforeAll(() => api.start());

      beforeEach(() => api.reset());

      afterAll(() => api.stop());

      describe('content-negotiation-all, media-type-parameter-rules', () => {
        itFailsOnExpress('labels a document with the JSON:API media type and no other parameter (#49)', async () => {
          const { headers } = await api.get('/articles/1');

          expect(headers['content-type']).toBe(JSON_API);
        });

        itFailsOnExpress('labels an errors document the same way (#49)', async () => {
          const { headers } = await api.get('/articles/999');

          expect(headers['content-type']).toBe(JSON_API);
        });

        it('answers 415 to a document sent under another media type', async () => {
          const { status } = await api.post('/articles', ARTICLE, { contentType: 'application/json' });

          expect(status).toBe(415);
        });
      });

      describe('content-negotiation-servers, Content-Type', () => {
        it.fails('answers 415 to a parameter other than ext and profile (#48)', async () => {
          const { status } = await api.post('/articles', ARTICLE, { contentType: WITH_CHARSET });

          expect(status).toBe(415);
        });

        it.fails('answers 415 to an unsupported extension (#48)', async () => {
          const { status } = await api.post('/articles', ARTICLE, { contentType: UNSUPPORTED_EXTENSION });

          expect(status).toBe(415);
        });

        it('ignores a profile it does not recognize', async () => {
          const { status } = await api.post('/articles', ARTICLE, { contentType: UNKNOWN_PROFILE });

          expect(status).toBe(201);
        });
      });

      describe('content-negotiation-servers, Accept', () => {
        it.fails('answers 406 when every JSON:API entry has another parameter (#48)', async () => {
          const { status } = await api.get('/articles/1', { accept: WITH_CHARSET });

          expect(status).toBe(406);
        });

        it.fails('answers 406 when every JSON:API entry asks for an unsupported extension (#48)', async () => {
          const { status } = await api.get('/articles/1', { accept: UNSUPPORTED_EXTENSION });

          expect(status).toBe(406);
        });

        it('serves a request with one entry it can answer, whatever the others ask for', async () => {
          const { status } = await api.get('/articles/1', {
            accept: `${WITH_CHARSET}, ${UNSUPPORTED_EXTENSION}, ${JSON_API}`,
          });

          expect(status).toBe(200);
        });

        it('does not read the weight of an entry as a media type parameter', async () => {
          const { status } = await api.get('/articles/1', { accept: `text/html, ${JSON_API};q=0.5` });

          expect(status).toBe(200);
        });

        it('ignores a profile it does not recognize, and does not claim to apply it', async () => {
          const { status, headers } = await api.get('/articles/1', { accept: UNKNOWN_PROFILE });

          expect(status).toBe(200);

          expect(headers['content-type']).not.toContain('profile');
        });
      });
    });
  }
});
