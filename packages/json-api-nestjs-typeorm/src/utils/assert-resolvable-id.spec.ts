import 'reflect-metadata';
import { Column, EntityNotFoundError } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { assertResolvableId } from './assert-resolvable-id.js';

const VALID_UUID = '3f4d6f2e-1b53-4f7a-9c1e-8a6b0d2f5c11';

@JsonApiResource({ resourceType: 'uuid-keyed-resources' })
class UuidKeyed {
  @Column('uuid')
  id?: string;
}

// The other way a column becomes a uuid: the generation strategy, not the type.
@JsonApiResource({ resourceType: 'generated-uuid-resources' })
class GeneratedUuidKeyed {
  @Column('varchar', { generated: 'uuid' })
  id?: string;
}

// The id property name comes from `@JsonApiResource`, never from a convention.
@JsonApiResource({ resourceType: 'renamed-key-resources', idPropertyName: 'reference' })
class RenamedKey {
  @Column('uuid')
  reference?: string;
}

@JsonApiResource({ resourceType: 'numeric-keyed-resources' })
class NumericKeyed {
  @Column('int')
  id?: number;
}

// The declared id property has no column at all — nothing to check it against.
@JsonApiResource({ resourceType: 'columnless-id-resources' })
class ColumnlessId {
  @Column('varchar')
  name?: string;

  id?: string;
}

const captureError = (run: () => void): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
};

describe('assertResolvableId', () => {
  it('refuses an id a uuid primary key could never hold', () => {
    expect(() => assertResolvableId(UuidKeyed, 'not-a-uuid')).toThrow(EntityNotFoundError);

    // A number can never be a uuid either.
    expect(() => assertResolvableId(UuidKeyed, 42)).toThrow(EntityNotFoundError);
  });

  it('accepts a well-formed uuid', () => {
    expect(() => assertResolvableId(UuidKeyed, VALID_UUID)).not.toThrow();
  });

  it('recognises a uuid column declared through its generation strategy', () => {
    expect(() => assertResolvableId(GeneratedUuidKeyed, 'not-a-uuid')).toThrow(EntityNotFoundError);

    expect(() => assertResolvableId(GeneratedUuidKeyed, VALID_UUID)).not.toThrow();
  });

  it('is a no-op on a non-uuid primary key', () => {
    expect(() => assertResolvableId(NumericKeyed, 'not-a-uuid')).not.toThrow();

    expect(() => assertResolvableId(NumericKeyed, 42)).not.toThrow();
  });

  it('is a no-op when the id property has no column', () => {
    expect(() => assertResolvableId(ColumnlessId, 'not-a-uuid')).not.toThrow();
  });

  it('names the `@JsonApiResource` id property in the criteria it reports', () => {
    const error = captureError(() => {
      assertResolvableId(RenamedKey, 'not-a-uuid');
    });

    expect(error).toBeInstanceOf(EntityNotFoundError);

    expect((error as EntityNotFoundError).entityClass).toBe(RenamedKey);

    // The same criteria a real lookup would have used — `reference`, not `id`.
    expect((error as EntityNotFoundError).criteria).toEqual({ reference: 'not-a-uuid' });
  });
});
