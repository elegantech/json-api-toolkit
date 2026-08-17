import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { Column } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { getJsonApiUpdateDto } from '../dto/json-api-dto-factory.js';
import { JsonApiValidationPipe } from './json-api-validation.pipe.js';

@JsonApiResource({ resourceType: 'samples' })
class Sample {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;
}

// The pipe receives the route's metatype, which is always a concrete class: the
// handlers extend the generated document, exactly as here.
class UpdateSampleDto extends getJsonApiUpdateDto(Sample) {}

interface IErrorEnvelope {
  errors: { code?: string; source?: { pointer?: string } }[];
}

const isErrorEnvelope = (value: unknown): value is IErrorEnvelope =>
  typeof value === 'object' && value !== null && 'errors' in value && Array.isArray(value.errors);

/**
 * The errors a body raises against the document, or none when it validates.
 */
const validate = async (body: unknown): Promise<IErrorEnvelope> => {
  try {
    await new JsonApiValidationPipe().transform(body, { type: 'body', metatype: UpdateSampleDto });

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

  // Round-tripping a document you just read is the case this protects: a
  // response carries these members, and echoing it back must not be a 422.
  it('still refuses a member the document does not declare, pointing at it', async () => {
    const { errors } = await validate(document({}, { attributes: { label: 'ok', roles: ['admin'] } }));

    expect(errors[0]).toMatchObject({ code: 'whitelistValidation', source: { pointer: '/data/attributes/roles' } });
  });
});
