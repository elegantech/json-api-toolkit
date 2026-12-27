import 'reflect-metadata';
import { Controller, HttpException } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { Column, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiBody } from '../decorators/json-api-body.decorator.js';
import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import {
  JsonApiCreateResource,
  JsonApiFetchResource,
  JsonApiUpdateResource,
} from '../decorators/json-api-rest-decorators.js';
import { getJsonApiCreateDto, getJsonApiUpdateDto } from '../dto/json-api-dto-factory.js';
import { JsonApiValidationPipe } from './json-api-validation.pipe.js';

@JsonApiResource({ resourceType: 'composers' })
class Composer {
  @PrimaryGeneratedColumn()
  id?: number;
}

@JsonApiResource({ resourceType: 'operas' })
class Opera {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  title?: string;

  @ManyToOne(() => Composer)
  composer?: Composer;
}

class CreateOperaDto extends getJsonApiCreateDto(Opera) {}

class UpdateOperaDto extends getJsonApiUpdateDto(Opera) {}

interface IReportedError {
  status?: string;
  code?: string;
  title?: string;
  source?: { pointer?: string };
}

interface IOutcome {
  status: number;
  errors: IReportedError[];
}

/**
 * The status and the errors a body is refused with, or `200` and no errors when it validates.
 */
const validate = async (metatype: new () => object, body: unknown): Promise<IOutcome> => {
  try {
    await new JsonApiValidationPipe().transform(body, { type: 'body', metatype });

    return { status: 200, errors: [] };
  } catch (error) {
    if (!(error instanceof HttpException)) {
      throw error;
    }

    const { errors } = error.getResponse() as { errors: IReportedError[] };

    return { status: error.getStatus(), errors };
  }
};

const pointers = ({ errors }: IOutcome): (string | undefined)[] => [
  ...new Set(errors.map((error) => error.source?.pointer)),
];

describe('the type of a resource object', () => {
  it('is required on create and on update', async () => {
    const created = await validate(CreateOperaDto, { data: { attributes: { title: 'Tosca' } } });

    expect(created.status).toBe(422);

    expect(pointers(created)).toEqual(['/data/type']);

    const updated = await validate(UpdateOperaDto, { data: { id: '1', attributes: { title: 'Tosca' } } });

    expect(updated.status).toBe(422);

    expect(pointers(updated)).toEqual(['/data/type']);
  });

  it('is not taken from the endpoint when it is empty', async () => {
    const outcome = await validate(CreateOperaDto, { data: { type: '', attributes: { title: 'Tosca' } } });

    expect(outcome.status).toBe(422);

    expect(outcome.errors).toMatchObject([{ code: 'isNotEmpty', source: { pointer: '/data/type' } }]);
  });

  it('answers 409 when it is not the type of the endpoint, with that error alone', async () => {
    const outcome = await validate(CreateOperaDto, { data: { type: 'composers', attributes: { title: 7 } } });

    expect(outcome).toEqual({
      status: 409,
      errors: [expect.objectContaining({ status: '409', code: 'MatchesResourceType', title: 'Conflict' })],
    });

    expect(pointers(outcome)).toEqual(['/data/type']);

    await expect(validate(UpdateOperaDto, { data: { type: 'composers', id: '1' } })).resolves.toMatchObject({
      status: 409,
    });
  });
});

describe('the id of a resource object', () => {
  it('is required on update', async () => {
    const outcome = await validate(UpdateOperaDto, { data: { type: 'operas', attributes: { title: 'Tosca' } } });

    expect(outcome.status).toBe(422);

    expect(pointers(outcome)).toEqual(['/data/id']);
  });

  it('may be left out on create', async () => {
    await expect(
      validate(CreateOperaDto, { data: { type: 'operas', attributes: { title: 'Tosca' } } })
    ).resolves.toEqual({ status: 200, errors: [] });
  });

  it('answers 403 on create', async () => {
    const outcome = await validate(CreateOperaDto, {
      data: { type: 'operas', id: '1', attributes: { title: 'Tosca' } },
    });

    expect(outcome).toEqual({
      status: 403,
      errors: [expect.objectContaining({ status: '403', code: 'json-api/CLIENT_GENERATED_ID', title: 'Forbidden' })],
    });

    expect(pointers(outcome)).toEqual(['/data/id']);

    // Whatever its shape: the server assigns the id, so no value of it is accepted.
    await expect(validate(CreateOperaDto, { data: { type: 'operas', id: 1 } })).resolves.toMatchObject({
      status: 403,
    });
  });

  it('answers 400 on create when something else is wrong, with every error', async () => {
    const outcome = await validate(CreateOperaDto, { data: { type: 'operas', id: '1', attributes: { nothing: 7 } } });

    expect(outcome.status).toBe(400);

    expect(pointers(outcome).toSorted()).toEqual(['/data/attributes/nothing', '/data/id']);
  });

  it('answers 409 on create when the type is not the one of the endpoint', async () => {
    const outcome = await validate(CreateOperaDto, { data: { type: 'composers', id: '1' } });

    expect(outcome).toEqual({ status: 409, errors: [expect.objectContaining({ code: 'MatchesResourceType' })] });
  });
});

const withComposer = (data: object): unknown => ({
  data: { type: 'operas', attributes: { title: 'Tosca' }, relationships: { composer: { data } } },
});

describe('the type of a resource a relationship names', () => {
  it('is still a validation failure, not a conflict, when it is another one', async () => {
    const outcome = await validate(CreateOperaDto, withComposer({ type: 'operas', id: '7' }));

    expect(outcome).toEqual({
      status: 422,
      errors: [expect.objectContaining({ status: '422', code: 'MatchesResourceType' })],
    });

    expect(pointers(outcome)).toEqual(['/data/relationships/composer/data/type']);
  });

  it('is still the one of the relationship when it is left out', async () => {
    await expect(validate(CreateOperaDto, withComposer({ id: '7' }))).resolves.toEqual({ status: 200, errors: [] });
  });
});

describe('the resource object in the OpenAPI document', () => {
  @Controller()
  class OperasController {
    @JsonApiFetchResource(Opera)
    getOpera(): void {}

    @JsonApiCreateResource(Opera)
    createOpera(@JsonApiBody() _body: CreateOperaDto): void {}

    @JsonApiUpdateResource(Opera)
    updateOpera(@JsonApiBody() _body: UpdateOperaDto): void {}
  }

  it('requires the type, and the id of a resource that already exists, and leaves the id out on create', async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [OperasController] }).compile();

    const app = moduleRef.createNestApplication();

    await app.init();

    const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());

    await app.close();

    const schemas = (document.components?.schemas ?? {}) as Record<
      string,
      { required?: string[]; properties?: Record<string, unknown> }
    >;

    const requiredOf = (schema: string): string[] =>
      (schemas[schema]?.required ?? []).filter((member) => member === 'type' || member === 'id');

    expect(requiredOf('OperaCreateDataDto')).toEqual(['type']);

    expect(requiredOf('OperaUpdateDataDto').toSorted()).toEqual(['id', 'type']);

    expect(requiredOf('OperaDataDto').toSorted()).toEqual(['id', 'type']);

    expect(schemas['OperaCreateDataDto']?.properties?.type).toEqual({ type: 'string', enum: ['operas'] });

    expect(schemas['OperaCreateDataDto']?.properties).not.toHaveProperty('id');
  });
});
