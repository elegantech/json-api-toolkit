import type { Server } from 'node:http';

import { type DynamicModule, Get, type INestApplication, Module, Post, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import type { IJsonApiNegotiationOptions } from './json-api-module-options.js';

import { JSON_API_MEDIA_TYPE } from './constants.js';
import { JsonApiController } from './decorators/json-api-controller.decorator.js';
import { JsonApiRawResponse } from './decorators/json-api-raw-response.decorator.js';
import { Produces } from './decorators/produces.decorator.js';
import { JsonApiModule } from './json-api.module.js';
import {
  adapterUnavailable,
  createHttpApplication,
  HTTP_ADAPTERS,
  type HttpAdapterName,
} from './test-support/http-adapters.js';

@JsonApiController('articles')
class ArticleController {
  @Get()
  @JsonApiRawResponse()
  list(): object {
    return { data: [] };
  }

  @Post()
  @JsonApiRawResponse()
  create(): object {
    return { data: null };
  }

  @Get('openapi.json')
  @Produces('application/json')
  openApi(): object {
    return { openapi: '3.1.0', paths: {} };
  }
}

// The controller lives in the application's own module, as it would in a real app: the guard `@JsonApiController`
// attaches is instantiated here, and only reaches the options because `JsonApiModule` is global.
@Module({ controllers: [ArticleController] })
class ArticleModule {}

/**
 * Boots `ArticleModule` beside `jsonApiModule` on `adapter`, the way an application imports both at its root.
 */
const boot = async (
  jsonApiModule: Type | DynamicModule,
  adapter: HttpAdapterName
): Promise<{ app: INestApplication; server: Server }> => {
  const moduleReference = await Test.createTestingModule({ imports: [jsonApiModule, ArticleModule] }).compile();

  // With a parser for JSON:API bodies, as an application has: a request the guard lets through is read.
  const app = await createHttpApplication(moduleReference, adapter, { jsonApiBodies: true });

  await app.init();

  // `getHttpServer()` is typed `any`; cast to `Server` so supertest gets a typed target.
  return { app, server: app.getHttpServer() as Server };
};

const WITH_CHARSET = `${JSON_API_MEDIA_TYPE}; charset=utf-8`;

// Sent as text, so that the client adds no media type of its own.
const DOCUMENT = JSON.stringify({ data: { type: 'articles' } });

const withNegotiation = (negotiation: IJsonApiNegotiationOptions): DynamicModule =>
  JsonApiModule.forRoot({ negotiation });

describe('content negotiation', () => {
  it('refuses to bootstrap a @JsonApiController without JsonApiModule', async () => {
    // Negotiating with defaults the application never chose would hide a missing import.
    await expect(Test.createTestingModule({ imports: [ArticleModule] }).compile()).rejects.toThrow(
      /JsonApiIncomingHeadersGuard/u
    );
  });

  for (const adapter of HTTP_ADAPTERS) {
    describe.skipIf(adapterUnavailable(adapter))(`on ${adapter}`, () => {
      let app: INestApplication | undefined;

      afterEach(async () => {
        await app?.close();

        app = undefined;
      });

      const serve = async (jsonApiModule: Type | DynamicModule): Promise<Server> => {
        const booted = await boot(jsonApiModule, adapter);

        app = booted.app;

        return booted.server;
      };

      describe('strict by default', () => {
        it('serves a request that accepts JSON:API', async () => {
          const response = await request(await serve(JsonApiModule))
            .get('/articles')
            .set('Accept', JSON_API_MEDIA_TYPE);

          expect(response.status).toBe(200);

          expect(response.headers['content-type']).toBe(JSON_API_MEDIA_TYPE);
        });

        it('answers 406 to Accept: application/json, with the errors document labelled as the JSON it accepts', async () => {
          const response = await request(await serve(JsonApiModule))
            .get('/articles')
            .set('Accept', 'application/json');

          expect(response.status).toBe(406);

          expect(response.headers['content-type']).toMatch(/^application\/json/u);

          expect(response.body).toMatchObject({ errors: [{ status: '406', source: { header: 'accept' } }] });
        });

        it('answers 406 to an empty Accept, labelled JSON:API', async () => {
          const response = await request(await serve(JsonApiModule.forRoot()))
            .get('/articles')
            .set('Accept', '');

          expect(response.status).toBe(406);

          expect(response.headers['content-type']).toBe(JSON_API_MEDIA_TYPE);
        });

        it('answers 415 to a body not sent as JSON:API', async () => {
          const response = await request(await serve(JsonApiModule))
            .post('/articles')
            .set('Accept', JSON_API_MEDIA_TYPE)
            .set('Content-Type', 'application/json')
            .send({ data: { type: 'articles' } });

          expect(response.status).toBe(415);

          expect(response.body).toMatchObject({ errors: [{ status: '415', source: { header: 'content-type' } }] });
        });

        it('answers 415 to a body sent with a charset, and names the parameter', async () => {
          const response = await request(await serve(JsonApiModule))
            .post('/articles')
            .set('Accept', JSON_API_MEDIA_TYPE)
            .set('Content-Type', WITH_CHARSET)
            .send(DOCUMENT);

          expect(response.status).toBe(415);

          expect(response.body).toMatchObject({
            errors: [
              { status: '415', detail: expect.stringMatching(/'charset'/u), source: { header: 'content-type' } },
            ],
          });
        });

        // The parser of no adapter reads such a body, which used to end in a server error.
        it('answers 415 to a Content-Type that names two media types', async () => {
          const response = await request(await serve(JsonApiModule))
            .post('/articles')
            .set('Accept', JSON_API_MEDIA_TYPE)
            .set('Content-Type', `text/plain, ${JSON_API_MEDIA_TYPE}`)
            .send(DOCUMENT);

          expect(response.status).toBe(415);
        });

        it('answers 406 to an Accept that weighs JSON:API zero', async () => {
          const response = await request(await serve(JsonApiModule))
            .get('/articles')
            .set('Accept', `${JSON_API_MEDIA_TYPE};q=0, application/json`);

          expect(response.status).toBe(406);
        });
      });

      describe('relaxed through JsonApiModule.forRoot()', () => {
        it('serves JSON:API to Accept: */* with noPreferenceAsJsonApi', async () => {
          const response = await request(await serve(withNegotiation({ noPreferenceAsJsonApi: true })))
            .get('/articles')
            .set('Accept', '*/*');

          expect(response.status).toBe(200);

          expect(response.headers['content-type']).toBe(JSON_API_MEDIA_TYPE);
        });

        it('serves JSON:API to Accept: application/json with plainJsonAsJsonApi', async () => {
          const response = await request(await serve(withNegotiation({ plainJsonAsJsonApi: true })))
            .get('/articles')
            .set('Accept', 'application/json');

          expect(response.status).toBe(200);

          expect(response.headers['content-type']).toBe(JSON_API_MEDIA_TYPE);
        });
      });

      describe('with ignoreCharset', () => {
        it('reads a body sent with a charset, and an Accept that has one, as JSON:API', async () => {
          const response = await request(await serve(withNegotiation({ ignoreCharset: true })))
            .post('/articles')
            .set('Accept', WITH_CHARSET)
            .set('Content-Type', WITH_CHARSET)
            .send(DOCUMENT);

          expect(response.status).toBe(201);

          // What it answers has none all the same.
          expect(response.headers['content-type']).toBe(JSON_API_MEDIA_TYPE);
        });

        it('still answers 415 to any other parameter', async () => {
          const response = await request(await serve(withNegotiation({ ignoreCharset: true })))
            .post('/articles')
            .set('Accept', JSON_API_MEDIA_TYPE)
            .set('Content-Type', `${WITH_CHARSET}; version=1`)
            .send(DOCUMENT);

          expect(response.status).toBe(415);
        });
      });

      describe('@Produces() under @JsonApiController', () => {
        it('serves its own media type untouched', async () => {
          const response = await request(await serve(JsonApiModule))
            .get('/articles/openapi.json')
            .set('Accept', 'application/json');

          expect(response.status).toBe(200);

          expect(response.headers['content-type']).toMatch(/^application\/json/u);

          expect(response.body).toEqual({ openapi: '3.1.0', paths: {} });
        });

        it('answers 406 to an Accept that rules it out', async () => {
          const response = await request(await serve(JsonApiModule))
            .get('/articles/openapi.json')
            .set('Accept', 'text/html');

          expect(response.status).toBe(406);

          expect(response.body).toMatchObject({ errors: [{ status: '406', code: 'NotAcceptable' }] });
        });
      });
    });
  }
});
