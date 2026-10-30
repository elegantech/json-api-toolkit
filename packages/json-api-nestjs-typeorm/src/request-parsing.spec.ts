import type { Server } from 'node:http';

import { Get, type INestApplication, Logger, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JSON_API_MEDIA_TYPE } from './constants.js';
import { JsonApiController } from './decorators/json-api-controller.decorator.js';
import { JsonApiRawResponse } from './decorators/json-api-raw-response.decorator.js';
import { JsonApiModule } from './json-api.module.js';
import {
  adapterUnavailable,
  createHttpApplication,
  HTTP_ADAPTERS,
  type IHttpApplicationOptions,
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
}

@Module({ controllers: [ArticleController] })
class ArticleModule {}

const postDocument = (server: Server) =>
  request(server)
    .post('/articles')
    .set('Accept', JSON_API_MEDIA_TYPE)
    .set('Content-Type', JSON_API_MEDIA_TYPE)
    .send({ data: { type: 'articles', attributes: { title: 'Hello' } } });

const getPage = (server: Server) => request(server).get('/articles?page[number]=2').set('Accept', JSON_API_MEDIA_TYPE);

// Body and query parsers are the application's to set up. Each case below runs once without the parser, where the
// request must fail as a misconfigured server rather than as a malformed request, and once with it — on each adapter,
// since each one parses differently by default.
for (const adapter of HTTP_ADAPTERS) {
  describe.skipIf(adapterUnavailable(adapter))(`request parsing on ${adapter}`, () => {
    let app: INestApplication | undefined;

    afterEach(async () => {
      vi.restoreAllMocks();

      await app?.close();

      app = undefined;
    });

    /**
     * Boots the application, set up as its `main.ts` would per `options`.
     */
    const serve = async (options?: IHttpApplicationOptions): Promise<Server> => {
      const moduleReference = await Test.createTestingModule({ imports: [JsonApiModule, ArticleModule] }).compile();

      const application = await createHttpApplication(moduleReference, adapter, options);

      await application.init();

      app = application;

      // `getHttpServer()` is typed `any`; cast to `Server` so supertest gets a typed target.
      return application.getHttpServer() as Server;
    };

    describe('bodies', () => {
      it('answers 500 when no parser reads a JSON:API body, naming the missing parser only in the log', async () => {
        const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

        // Nest's default JSON parser reads `application/json` only, on either adapter.
        const response = await postDocument(await serve());

        expect(response.status).toBe(500);

        expect(response.body).toMatchObject({ errors: [{ status: '500' }] });

        expect(JSON.stringify(response.body)).not.toContain('useBodyParser');

        expect(logError).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('useBodyParser'));
      });

      it('serves it once the application registers a parser for the media type', async () => {
        const response = await postDocument(await serve({ jsonApiBodies: true }));

        expect(response.status).toBe(201);
      });
    });

    describe('query parameters', () => {
      it('answers 500 when the query parser leaves a bracketed parameter flat, naming it only in the log', async () => {
        const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

        // Neither adapter nests brackets by default: Express 5 parses with its `simple` parser, platform-node with
        // `fast-querystring`.
        const response = await getPage(await serve());

        expect(response.status).toBe(500);

        expect(JSON.stringify(response.body)).not.toContain('query parser');

        expect(logError).toHaveBeenCalledWith(expect.any(String), expect.stringContaining("'page[number]'"));
      });

      it('serves it once the application nests bracketed parameters', async () => {
        const response = await getPage(await serve({ nestedQuery: true }));

        expect(response.status).toBe(200);
      });
    });
  });
}
