import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

import { createTestDatabase, type ITestDatabase } from '../test-support/pglite-data-source.js';
import { buildWhere } from './json-api-query-params-to-typeorm.js';

@Entity('shelves')
@JsonApiResource({ resourceType: 'shelves' })
class Shelf {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  code?: string;
}

@Entity('parts')
@JsonApiResource({ resourceType: 'parts' })
class Part {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  code?: string;

  @Column({ type: 'enum', enum: ['01', '1'] })
  grade?: string;

  @Column('bit varying')
  mask?: string;

  @Column('text', { array: true })
  aliases?: string[];

  @Column('jsonb')
  labels?: Record<string, string>;

  @Column('bigint')
  serial?: string;

  @Column('numeric')
  weight?: string;

  @Column('int')
  stock?: number;

  @Column('boolean')
  active?: boolean;

  @ManyToOne(() => Shelf)
  shelf?: Relation<Shelf> | null;
}

// Two parts whose values are the same number, spelled in another way, and a third one that spells other primitives.
const PARTS = [
  {
    code: '007',
    grade: '01',
    mask: '0101',
    aliases: ['010'],
    labels: { es: '007' },
    serial: '9007199254740993',
    weight: '0.12345678901234567891',
    stock: 7,
    active: true,
    shelf: { id: 1 },
  },
  {
    code: '7',
    grade: '1',
    mask: '101',
    aliases: ['10'],
    labels: { es: '7' },
    serial: '9007199254740992',
    weight: '0.12345678901234567892',
    stock: 8,
    active: false,
    shelf: { id: 2 },
  },
  {
    code: 'null',
    grade: '1',
    mask: '1',
    aliases: ['true'],
    labels: { es: '1e3' },
    serial: '3',
    weight: '3',
    stock: 9,
    active: false,
    shelf: null,
  },
];

describe('the values of a filter', () => {
  let database: ITestDatabase;

  const findIds = async (filter: Record<string, unknown>): Promise<number[]> => {
    const parts = await database.dataSource.getRepository(Part).find({
      select: { id: true },
      where: buildWhere(filter, Part),
      order: { id: 'ASC' },
    });

    return parts.map(({ id }) => Number(id));
  };

  beforeAll(async () => {
    database = await createTestDatabase([Shelf, Part]);

    await database.dataSource.manager.insert(Shelf, [{ code: '01' }, { code: '1' }]);

    await database.dataSource.manager.insert(Part, PARTS);
  });

  afterAll(() => database.close());

  it.each([
    ['equal', { code: '007' }, [1]],
    ['different', { code: { $ne: '007' } }, [2, 3]],
    ['in a list', { code: { $in: '007,x' } }, [1]],
    ['in a range', { code: { $between: '00,01' } }, [1]],
    ['like a pattern', { code: { $like: '007' } }, [1]],
    ['like a pattern, minding no case', { code: { $ilike: '007' } }, [1]],
    ['that reads as null', { code: 'null' }, [3]],
    ['of a relation', { shelf: { code: '01' } }, [1]],
    ['of a relation, with a dotted key', { 'shelf.code': '01' }, [1]],
    ['in a group of alternatives', { $or: [{ code: '007' }, { code: 'null' }] }, [1, 3]],
  ])('compares a text %s, as the client sent it', async (_case, filter, ids) => {
    await expect(findIds(filter)).resolves.toEqual(ids);
  });

  it.each([
    ['an enum', { grade: '01' }, [1]],
    ['the bits of a string', { mask: '0101' }, [1]],
    ['a member of a text array', { aliases: { $arrayContains: '010' } }, [1]],
    ['any of the members of a text array', { aliases: { $arrayOverlap: '010,true' } }, [1, 3]],
    ['a value of a dictionary', { labels: { $valueInAnyKeyEq: '007' } }, [1]],
    ['a pattern in a dictionary', { labels: { $valueInAnyKeyLike: '1e3' } }, [3]],
  ])('compares %s as the client sent it', async (_case, filter, ids) => {
    await expect(findIds(filter)).resolves.toEqual(ids);
  });

  it.each([
    ['a bigint', { serial: '9007199254740993' }, [1]],
    ['a bigint of a list', { serial: { $in: '9007199254740993,3' } }, [1, 3]],
    ['a numeric', { weight: '0.12345678901234567891' }, [1]],
  ])('keeps every digit of %s', async (_case, filter, ids) => {
    await expect(findIds(filter)).resolves.toEqual(ids);
  });

  it.each([
    ['an integer', { stock: '7' }, [1]],
    ['an integer with leading zeros', { stock: '007' }, [1]],
    ['a range of integers', { stock: { $between: '8,9' } }, [2, 3]],
    ['a numeric with trailing zeros', { weight: '3.00' }, [3]],
    ['a boolean', { active: 'true' }, [1]],
    ['a boolean written as a digit', { active: '0' }, [2, 3]],
  ])('reads %s', async (_case, filter, ids) => {
    await expect(findIds(filter)).resolves.toEqual(ids);
  });

  // In code, a `null` is a mistake TypeORM reports, and not the text "null".
  it('leaves the null of a filter built in code as it is', async () => {
    await expect(findIds({ code: null })).rejects.toThrow('Null value encountered');
  });
});
