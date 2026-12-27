import 'reflect-metadata';
import {
  Column,
  Entity,
  type EntityManager,
  EntityNotFoundError,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ClassType } from '@elegantech/json-api-core';

import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { createTestDatabase, type ITestDatabase } from '../test-support/pglite-data-source.js';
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

@JsonApiResource({ resourceType: 'text-keyed-resources' })
class TextKeyed {
  @Column('varchar')
  id?: string;
}

// The declared id property has no column at all — nothing to check it against.
@JsonApiResource({ resourceType: 'columnless-id-resources' })
class ColumnlessId {
  @Column('varchar')
  name?: string;

  id?: string;
}

@Entity('small_keyed')
@JsonApiResource({ resourceType: 'small-keyed-resources' })
class SmallKeyed {
  @PrimaryColumn('int2')
  id?: number;
}

// The type of this one is left to the driver.
@Entity('default_keyed')
@JsonApiResource({ resourceType: 'default-keyed-resources' })
class DefaultKeyed {
  @PrimaryGeneratedColumn()
  id?: number;
}

@Entity('big_keyed')
@JsonApiResource({ resourceType: 'big-keyed-resources', idPropertyName: 'serial' })
class BigKeyed {
  @PrimaryColumn('bigint')
  serial?: string;
}

/**
 * The manager of a database that is not running: what the check reads from it, and nothing else.
 */
const managerOf = (type: string, normalizedType: string): EntityManager =>
  ({
    connection: {
      options: { type },
      driver: { normalizeType: () => normalizedType },
      getMetadata: () => ({ findColumnWithPropertyName: () => ({}) }),
    },
  }) as unknown as EntityManager;

const captureError = (run: () => void): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
};

const refusalOf = (entity: ClassType<object>, id: string, manager?: EntityManager): unknown =>
  captureError(() => {
    assertResolvableId(entity, id, manager);
  });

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

  it('refuses an id an integer primary key could never hold', () => {
    for (const id of ['first', '', '1.0', '1e3', '0x1', '+1', ' 1', 1.5, Number.NaN]) {
      expect(() => assertResolvableId(NumericKeyed, id)).toThrow(EntityNotFoundError);
    }
  });

  it('accepts an integer', () => {
    for (const id of ['42', '-1', 42]) {
      expect(() => assertResolvableId(NumericKeyed, id)).not.toThrow();
    }
  });

  it('is a no-op on a text primary key', () => {
    expect(() => assertResolvableId(TextKeyed, 'not-a-uuid')).not.toThrow();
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

  it('says why no resource could have the id', () => {
    expect(refusalOf(UuidKeyed, 'undefined')).toMatchObject({ idDefect: 'it must be a UUID' });

    expect(refusalOf(NumericKeyed, 'undefined')).toMatchObject({ idDefect: 'it must be an integer' });

    expect(refusalOf(NumericKeyed, '2147483648', managerOf('postgres', 'integer'))).toMatchObject({
      idDefect: 'it is out of range',
    });
  });
});

describe('assertResolvableId with the size of an integer column', () => {
  let database: ITestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase([SmallKeyed, DefaultKeyed, BigKeyed]);
  });

  afterAll(() => database.close());

  it.each([
    [SmallKeyed, 'id', '32767', '32768'],
    [SmallKeyed, 'id', '-32768', '-32769'],
    [DefaultKeyed, 'id', '2147483647', '2147483648'],
    [DefaultKeyed, 'id', '-2147483648', '-2147483649'],
    [BigKeyed, 'serial', '9223372036854775807', '9223372036854775808'],
    [BigKeyed, 'serial', '-9223372036854775808', '-9223372036854775809'],
  ])('refuses what PostgreSQL does: %o.%s holds %s and not %s', async (entity, key, held, tooLarge) => {
    const { manager } = database.dataSource;

    expect(() => assertResolvableId(entity, held, manager)).not.toThrow();

    await expect(manager.findOneBy(entity, { [key]: held })).resolves.toBeNull();

    expect(() => assertResolvableId(entity, tooLarge, manager)).toThrow(EntityNotFoundError);

    await expect(manager.findOneBy(entity, { [key]: tooLarge })).rejects.toThrow('out of range');
  });

  it('does not know the size without the manager', () => {
    expect(() => assertResolvableId(DefaultKeyed, '2147483648')).not.toThrow();
  });

  it('follows the driver, for which a column with no type may be larger', () => {
    const manager = managerOf('cockroachdb', 'int8');

    expect(() => assertResolvableId(DefaultKeyed, '1000000000000000001', manager)).not.toThrow();

    expect(() => assertResolvableId(DefaultKeyed, '9223372036854775808', manager)).toThrow(EntityNotFoundError);
  });

  it('leaves the size to the databases whose types do not tell it', () => {
    expect(() => assertResolvableId(DefaultKeyed, '2147483648', managerOf('mysql', 'int'))).not.toThrow();

    expect(() => assertResolvableId(DefaultKeyed, '2147483648', managerOf('better-sqlite3', 'integer'))).not.toThrow();
  });
});
