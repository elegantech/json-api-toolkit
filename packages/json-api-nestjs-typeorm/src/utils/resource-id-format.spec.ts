import 'reflect-metadata';
import { Column, PrimaryGeneratedColumn } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { resolveResourceIdFormat } from './resource-id-format.js';

@JsonApiResource({ resourceType: 'uuid-keyed-formats' })
class UuidKeyed {
  @Column('varchar', { generated: 'uuid' })
  id?: string;
}

// Postgres hands a `bigint` over as a string, so the column decides and not the type of the property.
@JsonApiResource({ resourceType: 'bigint-keyed-formats', idPropertyName: 'serial' })
class BigintKeyed {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  serial?: string;

  @Column('uuid')
  id?: string;
}

@JsonApiResource({ resourceType: 'text-keyed-formats' })
class TextKeyed {
  @Column('varchar')
  id?: string;
}

@JsonApiResource({ resourceType: 'plain-formats' })
class Plain {
  id?: string;
}

@JsonApiResource({ resourceType: 'plain-integer-formats', idPropertyType: 'integer' })
class PlainInteger {
  id?: number;
}

describe('resolveResourceIdFormat', () => {
  it('reads the column behind the id property', () => {
    expect(resolveResourceIdFormat(UuidKeyed)).toBe('uuid');

    expect(resolveResourceIdFormat(BigintKeyed)).toBe('integer');

    expect(resolveResourceIdFormat(TextKeyed)).toBe('string');
  });

  it('follows `idPropertyType` where there is no column', () => {
    expect(resolveResourceIdFormat(Plain)).toBe('string');

    expect(resolveResourceIdFormat(PlainInteger)).toBe('integer');
  });
});
