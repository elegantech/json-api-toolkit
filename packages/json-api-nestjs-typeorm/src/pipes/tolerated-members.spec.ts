import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { Allow } from 'class-validator';
import { Column, ManyToMany, ManyToOne } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { getJsonApiResourceIdentifierDto, getJsonApiUpdateDto } from '../dto/json-api-dto-factory.js';
import { buildToManyRelationshipDtoClass } from '../dto/json-api.common.js';
import { type IJsonApiValidationOptions, JsonApiValidationPipe } from './json-api-validation.pipe.js';

@JsonApiResource({ resourceType: 'samples' })
class Sample {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;

  @Column('jsonb')
  source?: Record<string, unknown>;

  @ManyToOne(() => Sample)
  parent?: Sample;

  @ManyToMany(() => Sample)
  children?: Sample[];
}

// The pipe receives the route's metatype, which is always a concrete class: the
// handlers extend the generated document, exactly as here.
class UpdateSampleDto extends getJsonApiUpdateDto(Sample) {}

class SampleChildrenDto extends buildToManyRelationshipDtoClass(getJsonApiResourceIdentifierDto(Sample)) {}

// An application may add to a generated document, and what it declares is its own.
class ExtendedSampleDto extends getJsonApiUpdateDto(Sample) {
  @Allow()
  trace?: { id: string };
}

// A document written by hand describes what it takes, and nothing in it is dropped.
class HandWrittenDto {
  @Allow()
  data?: unknown;
}

interface IErrorEnvelope {
  errors: { code?: string; source?: { pointer?: string } }[];
}

const isErrorEnvelope = (value: unknown): value is IErrorEnvelope =>
  typeof value === 'object' && value !== null && 'errors' in value && Array.isArray(value.errors);

/**
 * The errors a body raises against the document, or none when it validates.
 */
const validate = async (
  body: unknown,
  metatype: new () => object = UpdateSampleDto,
  options: IJsonApiValidationOptions = {}
): Promise<IErrorEnvelope> => {
  try {
    await new JsonApiValidationPipe(options).transform(body, { type: 'body', metatype });

    return { errors: [] };
  } catch (error) {
    if (!(error instanceof HttpException)) {
      throw error;
    }

    const response = error.getResponse();

    if (!isErrorEnvelope(response)) {
      throw error;
    }

    return response;
  }
};

const document = (extra: Record<string, unknown>, resource: Record<string, unknown> = {}): unknown => ({
  data: { type: 'samples', id: '0192f0c2-0000-7000-8000-000000000001', attributes: { label: 'ok' }, ...resource },
  ...extra,
});

describe('members JSON:API allows but this layer ignores', () => {
  it('accepts a document that carries `meta`, `links` or `jsonapi`', async () => {
    const { errors } = await validate(
      document({ meta: { note: 'anything' }, links: { self: '/v1/samples/1' }, jsonapi: { version: '1.1' } })
    );

    expect(errors).toEqual([]);
  });

  it('accepts a resource object that carries `meta` or `links`', async () => {
    const { errors } = await validate(document({}, { meta: { note: 'anything' }, links: { self: '/v1/samples/1' } }));

    expect(errors).toEqual([]);
  });

  it('accepts an `included`, and a `lid` in the resource object', async () => {
    const { errors } = await validate(document({ included: [] }, { lid: 'local-1' }));

    expect(errors).toEqual([]);
  });

  it('still refuses an attribute the resource does not have, pointing at it', async () => {
    const { errors } = await validate(document({}, { attributes: { label: 'ok', roles: ['admin'] } }));

    expect(errors[0]).toMatchObject({ code: 'whitelistValidation', source: { pointer: '/data/attributes/roles' } });
  });
});

const OTHER = '0192f0c2-0000-7000-8000-000000000002';

/**
 * The body a handler of `metatype` receives.
 */
const receive = async (body: unknown, metatype: new () => object = UpdateSampleDto): Promise<unknown> =>
  new JsonApiValidationPipe().transform(body, { type: 'body', metatype });

describe('members a server must ignore', () => {
  it('drops the ones JSON:API does not define, wherever they are', async () => {
    const relationships = { parent: { data: { type: 'samples', id: OTHER, foo: 1 }, foo: 1 } };

    await expect(receive(document({ foo: 1 }, { foo: 1, relationships }))).resolves.toEqual(
      document({}, { relationships: { parent: { data: { type: 'samples', id: OTHER } } } })
    );
  });

  it('drops the @-members, also next to the fields', async () => {
    const attributes = { label: 'ok', '@note': 1 };

    const relationships = { '@note': 1, parent: { data: null, '@note': 1 } };

    await expect(receive(document({ '@note': 1 }, { '@note': 1, attributes, relationships }))).resolves.toEqual(
      document({}, { relationships: { parent: { data: null } } })
    );
  });

  it('leaves the value of an attribute as it is', async () => {
    const attributes = { source: { '@type': 'Book', foo: { '@id': 1 } } };

    await expect(receive(document({}, { attributes }))).resolves.toEqual(document({}, { attributes }));
  });

  it('drops them from the identifiers of a relationship route', async () => {
    await expect(
      receive({ data: [{ type: 'samples', id: OTHER, foo: 1 }], foo: 1 }, SampleChildrenDto)
    ).resolves.toEqual({ data: [{ type: 'samples', id: OTHER }] });
  });

  it('keeps the ones a class that extends the document declares', async () => {
    await expect(receive(document({ trace: { id: 'a', '@b': 1 }, foo: 1 }), ExtendedSampleDto)).resolves.toEqual(
      document({ trace: { id: 'a', '@b': 1 } })
    );
  });

  it('drops nothing from a class written by hand, which refuses them', async () => {
    const { errors } = await validate({ data: { foo: 1 }, foo: 1 }, HandWrittenDto);

    expect(errors).toMatchObject([{ code: 'whitelistValidation' }]);
  });

  it('does not change the body of the request', async () => {
    const body = document({ foo: 1 }, { foo: 1 });

    const copy = structuredClone(body);

    await receive(body);

    expect(body).toEqual(copy);
  });
});

describe('a relationship to a resource named by its lid', () => {
  it('is refused, pointing at the lid', async () => {
    const { errors } = await validate(
      document({}, { relationships: { parent: { data: { type: 'samples', lid: 'a' } } } })
    );

    expect(errors).toMatchObject([
      {
        status: '422',
        code: 'json-api/UNSUPPORTED_LOCAL_ID',
        source: { pointer: '/data/relationships/parent/data/lid' },
      },
    ]);
  });

  it('is accepted when it also has the id', async () => {
    const { errors } = await validate(
      document({}, { relationships: { parent: { data: { type: 'samples', id: OTHER, lid: 'a' } } } })
    );

    expect(errors).toEqual([]);
  });
});

describe('refuseUnknownMembers', () => {
  const strict = { refuseUnknownMembers: true };

  it('refuses the members JSON:API does not define, pointing at each one', async () => {
    const { errors } = await validate(document({ foo: 1 }, { atributes: { label: 'x' } }), UpdateSampleDto, strict);

    expect(errors.map(({ code, source }) => [code, source?.pointer]).toSorted()).toEqual([
      ['whitelistValidation', '/data/atributes'],
      ['whitelistValidation', '/foo'],
    ]);

    const outcome = await validate({ data: [{ type: 'samples', id: OTHER, foo: 1 }] }, SampleChildrenDto, strict);

    expect(outcome.errors).toMatchObject([{ source: { pointer: '/data/0/foo' } }]);
  });

  it('still ignores the ones it does define', async () => {
    const { errors } = await validate(
      document({ '@note': 1, included: [] }, { lid: 'a', attributes: { label: 'ok', '@note': 1 } }),
      UpdateSampleDto,
      strict
    );

    expect(errors).toEqual([]);
  });
});
