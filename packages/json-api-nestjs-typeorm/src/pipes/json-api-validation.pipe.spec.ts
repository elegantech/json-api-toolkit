import type { Server } from 'node:http';

import { Body, Controller, type INestApplication, Module, Post } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { IsNotEmpty, IsString } from 'class-validator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { JsonApiRawBody } from '../decorators/json-api-raw-body.decorator.js';
import { Nested } from '../utils/class-validator-decorators.js';
import { JsonApiValidationPipe } from './json-api-validation.pipe.js';

class CredentialsDto {
  @IsString()
  @IsNotEmpty()
  password!: string;
}

@JsonApiRawBody()
class RawBodyDto {
  @Nested(CredentialsDto, { required: true })
  credentials!: CredentialsDto;
}

class JsonApiAttributesDto {
  @Nested(CredentialsDto, { required: true })
  credentials!: CredentialsDto;
}

class JsonApiDataDto {
  @Nested(JsonApiAttributesDto, { required: true })
  attributes!: JsonApiAttributesDto;
}

class JsonApiBodyDto {
  @Nested(JsonApiDataDto, { required: true })
  data!: JsonApiDataDto;
}

@Controller()
class ProbeController {
  // The raw route layers a param-level pipe on top of the global one — the
  // setup apps use for non-envelope endpoints. The global pipe runs first, so
  // the test also proves the marker is honoured by whichever instance throws.
  @Post('raw')
  raw(@Body(new JsonApiValidationPipe({ transform: true })) body: RawBodyDto): unknown {
    return body;
  }

  @Post('json-api')
  jsonApi(@Body() body: JsonApiBodyDto): unknown {
    return body;
  }
}

@Module({
  controllers: [ProbeController],
  providers: [{ provide: APP_PIPE, useClass: JsonApiValidationPipe }],
})
class ProbeModule {}

interface IErrorEnvelope {
  errors: Array<{ source?: { pointer?: string } }>;
}

const isErrorEnvelope = (value: unknown): value is IErrorEnvelope =>
  typeof value === 'object' && value !== null && 'errors' in value && Array.isArray(value.errors);

/**
 * Collects the `source.pointer` of every error in a JSON:API error envelope.
 */
const pointersOf = (body: unknown): string[] => {
  if (!isErrorEnvelope(body)) {
    return [];
  }

  return body.errors.flatMap((error) => (error.source?.pointer === undefined ? [] : [error.source.pointer]));
};

describe('JsonApiValidationPipe', () => {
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

  it('emits a plain JSON Pointer for a @JsonApiRawBody() DTO', async () => {
    const response = await request(server).post('/raw').send({ credentials: {} });

    expect(response.status).toBe(422);

    const pointers = pointersOf(response.body);

    expect(pointers).toContain('/credentials/password');

    expect(pointers.some((pointer) => pointer.startsWith('/data/attributes'))).toBe(false);
  });

  it('keeps the JSON:API pointer for an unmarked (envelope) DTO', async () => {
    const response = await request(server)
      .post('/json-api')
      .send({ data: { attributes: { credentials: {} } } });

    expect(response.status).toBe(422);

    expect(pointersOf(response.body)).toContain('/data/attributes/credentials/password');
  });
});
