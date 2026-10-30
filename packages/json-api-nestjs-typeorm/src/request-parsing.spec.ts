import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Server } from 'node:http';

import { Get, type INestApplication, Logger, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JSON_API_MEDIA_TYPE } from './constants.js';
import { JsonApiController } from './decorators/json-api-controller.decorator.js';
import { JsonApiRawResponse } from './decorators/json-api-raw-response.decorator.js';
import { JsonApiModule } from './json-api.module.js';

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
// request must fail as a misconfigured server rather than as a malformed request, and once with it.
describe('request parsing', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();

    await app?.close();

    app = undefined;
  });

  /**
   * Boots the application; `bootstrap` stands for what its `main.ts` does before listening.
   */
  const serve = async (bootstrap?: (application: NestExpressApplication) => void): Promise<Server> => {
    const moduleReference = await Test.createTestingModule({ imports: [JsonApiModule, ArticleModule] }).compile();

    const application = moduleReference.createNestApplication<NestExpressApplication>();

    bootstrap?.(application);

    await application.init();

    app = application;

    // `getHttpServer()` is typed `any`; cast to `Server` so supertest gets a typed target.
    return application.getHttpServer() as Server;
  };

  describe('bodies', () => {
    it('answers 500 when no parser reads a JSON:API body, naming the missing parser only in the log', async () => {
      const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

      // Nest's default JSON parser reads `application/json` only.
      const response = await postDocument(await serve());

      expect(response.status).toBe(500);

      expect(response.body).toMatchObject({ errors: [{ status: '500' }] });

      expect(JSON.stringify(response.body)).not.toContain('useBodyParser');

      expect(logError).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('useBodyParser'));
    });

    it('serves it once the application registers a parser for the media type', async () => {
      const server = await serve((application) => {
        application.useBodyParser('json', { type: ['application/json', JSON_API_MEDIA_TYPE] });
      });

      const response = await postDocument(server);

      expect(response.status).toBe(201);
    });
  });

  describe('query parameters', () => {
    it('answers 500 when the query parser leaves a bracketed parameter flat, naming it only in the log', async () => {
      const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

      // Express 5 parses query strings with its `simple` parser by default, which does not nest brackets.
      const response = await getPage(await serve());

      expect(response.status).toBe(500);

      expect(JSON.stringify(response.body)).not.toContain('query parser');

      expect(logError).toHaveBeenCalledWith(expect.any(String), expect.stringContaining("'page[number]'"));
    });

    it('serves it once the application nests bracketed parameters', async () => {
      const server = await serve((application) => {
        application.set('query parser', 'extended');
      });

      const response = await getPage(server);

      expect(response.status).toBe(200);
    });
  });
});
