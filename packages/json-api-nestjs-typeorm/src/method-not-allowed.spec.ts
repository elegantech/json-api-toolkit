import type { Server } from 'node:http';

import { Controller, Get, type INestApplication, Module, NotFoundException, Param } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { JsonApiModule } from './json-api.module.js';
import { adapterUnavailable, createHttpApplication, HTTP_ADAPTERS } from './test-support/http-adapters.js';

@Controller('units')
class UnitController {
  @Get()
  list(): object {
    return { data: [] };
  }

  @Get(':id')
  show(@Param('id') id: string): object {
    if (id === 'missing') {
      throw new NotFoundException(`No unit ${id}.`);
    }

    return { data: { type: 'units', id } };
  }
}

@Module({ controllers: [UnitController] })
class UnitModule {}

// The `Allow` header comes from each adapter's live router, whose internals neither adapter documents: these run
// against the real routers, so a change in either one fails here instead of quietly turning every 405 into a 404.
for (const adapter of HTTP_ADAPTERS) {
  describe.skipIf(adapterUnavailable(adapter))(`405 Method Not Allowed on ${adapter}`, () => {
    let app: INestApplication | undefined;

    let server: Server;

    beforeAll(async () => {
      const moduleReference = await Test.createTestingModule({ imports: [JsonApiModule, UnitModule] }).compile();

      app = await createHttpApplication(moduleReference, adapter);

      app.setGlobalPrefix('v1');

      await app.init();

      // `getHttpServer()` is typed `any`; cast to `Server` so supertest gets a typed target.
      server = app.getHttpServer() as Server;
    });

    afterAll(async () => {
      await app?.close();
    });

    it('answers 405 with Allow to a method the path is not served under', async () => {
      const response = await request(server).post('/v1/units');

      expect(response.status).toBe(405);

      expect(response.headers['allow']).toBe('GET, HEAD, OPTIONS');

      expect(response.body).toMatchObject({ errors: [{ status: '405', title: 'Method Not Allowed' }] });
    });

    it('reads parameterized routes', async () => {
      const response = await request(server).delete('/v1/units/42');

      expect(response.status).toBe(405);

      expect(response.headers['allow']).toBe('GET, HEAD, OPTIONS');
    });

    it('answers a plain OPTIONS with 204 and Allow', async () => {
      const response = await request(server).options('/v1/units');

      expect(response.status).toBe(204);

      expect(response.headers['allow']).toBe('GET, HEAD, OPTIONS');
    });

    it('keeps 404 for a path no route serves', async () => {
      const response = await request(server).post('/v1/nope');

      expect(response.status).toBe(404);

      expect(response.headers['allow']).toBeUndefined();
    });

    it('keeps 404 for a domain 404 on a matched route', async () => {
      const response = await request(server).get('/v1/units/missing');

      expect(response.status).toBe(404);

      expect(response.headers['allow']).toBeUndefined();
    });
  });
}
