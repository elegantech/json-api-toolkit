import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Server } from 'node:http';

import {
  type ArgumentMetadata,
  Body,
  Controller,
  Get,
  type INestApplication,
  Module,
  Post,
  Query,
} from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { jsonApiRawBodySchema } from '../decorators/json-api-raw-body.decorator.js';
import { nestOlderThan } from '../test-support/nest-version.js';
import { JsonApiValidationPipe } from './json-api-validation.pipe.js';

/**
 * A hand-rolled Standard Schema.
 *
 * The pipe validates against the spec, not against a particular library, so these tests implement `~standard` directly
 * rather than pulling Zod or Valibot in just to exercise the branch. Anything that satisfies the spec — Zod, Valibot,
 * ArkType — reaches the pipe through the very same shape.
 */
const schemaOf = <TOutput>(
  validate: (value: unknown) => StandardSchemaV1.Result<TOutput>
): StandardSchemaV1<unknown, TOutput> => ({
  '~standard': { version: 1, vendor: 'toolkit-tests', validate },
});

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/**
 * Requires a non-empty `data.attributes.title`, reporting the failure at that exact path.
 */
const documentSchema = schemaOf((value) => {
  const title = asRecord(asRecord(asRecord(value).data).attributes).title;

  if (typeof title === 'string' && title.length > 0) {
    return { value };
  }

  return { issues: [{ message: 'Expected a non-empty title.', path: ['data', 'attributes', 'title'] }] };
});

/**
 * The raw (non-envelope) counterpart: a flat body whose pointers must not be rooted at `/data/attributes`.
 */
const rawSchema = jsonApiRawBodySchema(
  schemaOf((value) => {
    const password = asRecord(asRecord(value).credentials).password;

    if (typeof password === 'string' && password.length > 0) {
      return { value };
    }

    return { issues: [{ message: 'Expected a password.', path: ['credentials', 'password'] }] };
  })
);

/**
 * A refinement over the whole document: an issue with no path, so no `source` can be built.
 */
const refinementSchema = schemaOf(() => ({
  issues: [{ message: 'The document is inconsistent.' }],
}));

/**
 * Coerces `size` to a number, which only reaches the handler when the schema output is returned.
 */
const querySchema = schemaOf((value) => {
  const size = asRecord(value).size;

  if (size === undefined) {
    return { issues: [{ message: 'Expected a page size.', path: ['size'] }] };
  }

  return { value: { size: Number(size) } };
});

/**
 * Reports an array member, to prove numeric path segments survive into the pointer.
 */
const tagsSchema = schemaOf(() => ({
  issues: [{ message: 'Expected a tag.', path: ['data', 'attributes', 'tags', 1] }],
}));

@Controller()
class ProbeController {
  @Post('document')
  document(@Body({ schema: documentSchema }) body: unknown): unknown {
    return body;
  }

  @Post('raw')
  raw(@Body({ schema: rawSchema }) body: unknown): unknown {
    return body;
  }

  @Post('refinement')
  refinement(@Body({ schema: refinementSchema }) body: unknown): unknown {
    return body;
  }

  @Post('tags')
  tags(@Body({ schema: tagsSchema }) body: unknown): unknown {
    return body;
  }

  @Get('search')
  search(@Query({ schema: querySchema }) query: unknown): unknown {
    return query;
  }
}

@Module({
  controllers: [ProbeController],
  providers: [{ provide: APP_PIPE, useClass: JsonApiValidationPipe }],
})
class ProbeModule {}

interface IErrorEnvelope {
  errors: Array<{
    status?: string;
    code?: string;
    detail?: string;
    meta?: { value?: unknown };
    source?: { pointer?: string; parameter?: string };
  }>;
}

const isErrorEnvelope = (value: unknown): value is IErrorEnvelope =>
  typeof value === 'object' && value !== null && 'errors' in value && Array.isArray(value.errors);

const errorsOf = (body: unknown): IErrorEnvelope['errors'] => (isErrorEnvelope(body) ? body.errors : []);

describe.skipIf(nestOlderThan(12))('JsonApiValidationPipe with a Standard Schema', () => {
  let app: INestApplication;

  let server: Server;

  beforeAll(async () => {
    const moduleReference = await Test.createTestingModule({ imports: [ProbeModule] }).compile();

    app = moduleReference.createNestApplication();

    await app.init();

    // `getHttpServer()` is typed `any`; cast to `Server` so supertest gets a typed target.
    server = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports schema issues through the JSON:API error envelope', async () => {
    const response = await request(server)
      .post('/document')
      .send({ data: { attributes: { title: '' } } });

    expect(response.status).toBe(422);

    const [error] = errorsOf(response.body);

    expect(error?.status).toBe('422');

    expect(error?.detail).toBe('Expected a non-empty title.');

    expect(error?.source?.pointer).toBe('/data/attributes/title');

    // A Standard Schema issue has no machine-readable identifier, unlike a
    // class-validator constraint, so the envelope carries no `code`.
    expect(error?.code).toBeUndefined();
  });

  it('echoes the offending member under meta.value', async () => {
    const response = await request(server)
      .post('/document')
      .send({ data: { attributes: { title: '' } } });

    expect(errorsOf(response.body)[0]?.meta?.value).toBe('');
  });

  it('keeps numeric path segments in the pointer', async () => {
    const response = await request(server)
      .post('/tags')
      .send({ data: { attributes: { tags: ['a', ''] } } });

    expect(errorsOf(response.body)[0]?.source?.pointer).toBe('/data/attributes/tags/1');
  });

  it('emits a plain JSON Pointer for a schema marked with jsonApiRawBodySchema', async () => {
    const response = await request(server).post('/raw').send({ credentials: {} });

    expect(response.status).toBe(422);

    const pointers = errorsOf(response.body).map((error) => error.source?.pointer);

    expect(pointers).toContain('/credentials/password');

    expect(pointers.some((pointer) => pointer?.startsWith('/data/attributes'))).toBe(false);
  });

  it('omits source for an issue that carries no path', async () => {
    const response = await request(server).post('/refinement').send({ data: {} });

    expect(response.status).toBe(422);

    const [error] = errorsOf(response.body);

    expect(error?.detail).toBe('The document is inconsistent.');

    expect(error?.source).toBeUndefined();
  });

  it('reports a query issue with source.parameter instead of a pointer', async () => {
    const response = await request(server).get('/search');

    expect(response.status).toBe(422);

    const [error] = errorsOf(response.body);

    expect(error?.source?.parameter).toBe('size');

    expect(error?.source?.pointer).toBeUndefined();
  });

  it('keeps the request value untouched when transform is switched off', async () => {
    const pipe = new JsonApiValidationPipe({ transform: false });

    const input = { size: '10' };

    // Exercised directly rather than over HTTP: the app's global pipe would
    // already have applied the schema output before a param-level instance
    // could be reached.
    const result = await pipe.transform(input, { type: 'query', schema: querySchema } as ArgumentMetadata);

    expect(result).toBe(input);
  });

  it('returns the schema output, so coercions reach the handler', async () => {
    const response = await request(server).get('/search').query({ size: '10' });

    expect(response.status).toBe(200);

    expect(response.body).toEqual({ size: 10 });
  });
});
