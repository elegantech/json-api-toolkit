import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { Column, ManyToMany, ManyToOne } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { getJsonApiCreateDto, getJsonApiResourceIdentifierDto } from '../dto/json-api-dto-factory.js';
import { buildToOneRelationshipDtoClass } from '../dto/json-api.common.js';
import { JsonApiValidationPipe } from './json-api-validation.pipe.js';

@JsonApiResource({ resourceType: 'couriers' })
class Courier {
  @Column('uuid')
  id?: string;
}

@JsonApiResource({ resourceType: 'parcels' })
class Parcel {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;

  @ManyToOne(() => Courier)
  courier?: Courier;

  @ManyToOne(() => Courier, { nullable: true })
  backup?: Courier | null;

  @ManyToMany(() => Courier)
  watchers?: Courier[];
}

// The pipe receives the route's metatype, which is always a concrete class: the
// handlers extend the generated documents, exactly as here.
class CreateParcelDto extends getJsonApiCreateDto(Parcel, { requiredRelationships: ['courier', 'watchers'] }) {}

class CreateAnyParcelDto extends getJsonApiCreateDto(Parcel) {}

class CreateMappedParcelDto extends getJsonApiCreateDto(Parcel, {
  relationshipsMap: { courier: buildToOneRelationshipDtoClass(getJsonApiResourceIdentifierDto(Courier)) },
  requiredRelationships: ['courier'],
}) {}

interface IErrorEnvelope {
  errors: { code?: string; detail?: string; source?: { pointer?: string } }[];
}

const isErrorEnvelope = (value: unknown): value is IErrorEnvelope =>
  typeof value === 'object' && value !== null && 'errors' in value && Array.isArray(value.errors);

/**
 * The errors a body raises against `metatype`, or none when it validates.
 */
const validate = async (metatype: new () => object, body: unknown): Promise<IErrorEnvelope> => {
  try {
    await new JsonApiValidationPipe().transform(body, { type: 'body', metatype });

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

/**
 * Asserts that every error lands on `pointer` and that the first says the member is missing. One member raises one
 * error per failed constraint (`isDefined`, then `isObject`, …), all at the same pointer.
 */
const expectMissingAt = ({ errors }: IErrorEnvelope, pointer: string): void => {
  expect(errors[0]).toMatchObject({ code: 'isDefined', source: { pointer } });

  expect(new Set(errors.map((error) => error.source?.pointer))).toEqual(new Set([pointer]));
};

const courier = { data: { type: 'couriers', id: '0192f0c2-0000-7000-8000-000000000001' } };

const post = (relationships?: Record<string, unknown>): unknown => ({
  data: { type: 'parcels', attributes: { label: 'box' }, ...(relationships ? { relationships } : {}) },
});

describe('a relationship the write document requires', () => {
  it('answers 422 at the member when it is omitted', async () => {
    const result = await validate(CreateParcelDto, post({ watchers: { data: [] } }));

    expectMissingAt(result, '/data/relationships/courier');
  });

  // Without the container there is nothing to validate the members against, so
  // the omission has to fail one level up or it would pass unnoticed.
  it('answers 422 at `relationships` when the document has none', async () => {
    const result = await validate(CreateParcelDto, post());

    expectMissingAt(result, '/data/relationships');
  });

  // `null` linkage names no resource, so it cannot satisfy a requirement to name one.
  it('answers 422 at the linkage when a required to-one is sent as `{ data: null }`', async () => {
    const result = await validate(CreateParcelDto, post({ courier: { data: null }, watchers: { data: [] } }));

    expectMissingAt(result, '/data/relationships/courier/data');
  });

  // An empty set is still a value the client chose, unlike an absent member.
  it('accepts an empty to-many linkage', async () => {
    const result = await validate(CreateParcelDto, post({ courier, watchers: { data: [] } }));

    expect(result.errors).toEqual([]);
  });

  it('leaves the relationships it does not name optional', async () => {
    const result = await validate(CreateParcelDto, post({ courier, watchers: { data: [] }, backup: { data: null } }));

    expect(result.errors).toEqual([]);
  });
});

describe('without `requiredRelationships`', () => {
  // What a nested route relies on: there the parent comes from the path.
  it('lets a document omit every relationship', async () => {
    const result = await validate(CreateAnyParcelDto, post());

    expect(result.errors).toEqual([]);
  });

  it('keeps accepting a `null` to-one linkage', async () => {
    const result = await validate(CreateAnyParcelDto, post({ courier: { data: null } }));

    expect(result.errors).toEqual([]);
  });
});

describe('a required key of `relationshipsMap`', () => {
  it('answers 422 at the member when it is omitted', async () => {
    const result = await validate(CreateMappedParcelDto, post({}));

    expectMissingAt(result, '/data/relationships/courier');
  });

  // The mapped class is the relationship's whole schema, so its own rules decide `data`.
  it('leaves the linkage to the mapped class', async () => {
    const result = await validate(CreateMappedParcelDto, post({ courier: { data: null } }));

    expect(result.errors).toEqual([]);
  });
});
