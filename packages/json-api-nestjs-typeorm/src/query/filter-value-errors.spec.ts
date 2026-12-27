import { HttpException } from '@nestjs/common';
import {
  Column,
  CreateDateColumn,
  Entity,
  type EntityManager,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  VersionColumn,
} from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IJsonApiError } from '@elegantech/json-api-core';

import { JsonApiResourceField } from '#/decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

import { createTestDatabase, type ITestDatabase } from '../test-support/pglite-data-source.js';
import { buildWhere } from './json-api-query-params-to-typeorm.js';

const STATUSES = ['draft', 'live'];

@Entity('samples')
@JsonApiResource({ resourceType: 'samples' })
class Sample {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('smallint', { nullable: true })
  small?: number | null;

  @Column('numeric', { nullable: true })
  weight?: string | null;

  @Column('double precision', { nullable: true })
  ratio?: number | null;

  @Column('real', { nullable: true })
  factor?: number | null;

  @Column('boolean', { nullable: true })
  active?: boolean | null;

  @Column({ type: 'enum', enum: STATUSES, nullable: true })
  status?: string | null;

  @Column({ type: 'enum', enum: STATUSES, nullable: true })
  @JsonApiResourceField({ hidden: true })
  review?: string | null;

  @Column('uuid', { nullable: true })
  token?: string | null;

  @Column('date', { nullable: true })
  day?: string | null;

  @Column('time', { nullable: true })
  hour?: string | null;

  @Column('text', { nullable: true })
  title?: string | null;

  @Column('inet', { nullable: true })
  address?: string | null;

  @Column('int', { array: true, nullable: true })
  sizes?: number[] | null;

  @Column('text', { array: true, nullable: true })
  aliases?: string[] | null;

  @Column('jsonb', { nullable: true })
  labels?: object | null;

  @CreateDateColumn()
  createdAt?: Date;

  @VersionColumn()
  revision?: number;

  @ManyToOne(() => Sample)
  parent?: Relation<Sample> | null;
}

describe('a filter with a value the column cannot hold', () => {
  let database: ITestDatabase;

  let manager: EntityManager;

  const errorsOf = (filter: Record<string, unknown>): IJsonApiError[] => {
    try {
      buildWhere(filter, Sample, manager);
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 422) {
        return (error.getResponse() as { errors: IJsonApiError[] }).errors;
      }

      throw error;
    }

    return [];
  };

  beforeAll(async () => {
    database = await createTestDatabase([Sample]);

    ({ manager } = database.dataSource);
  });

  afterAll(() => database.close());

  it.each([
    ['isInt', { id: 'first' }, 'filter[id]'],
    ['isInt', { id: '1.5' }, 'filter[id]'],
    ['isInt', { id: '' }, 'filter[id]'],
    ['isInt', { id: { $gt: '1e3' } }, 'filter[id][gt]'],
    ['isInt', { id: { $in: '1,first' } }, 'filter[id][in]'],
    ['isInt', { id: { $between: '1,first' } }, 'filter[id][between]'],
    ['isInt', { id: '2147483648' }, 'filter[id]'],
    ['isInt', { small: '32768' }, 'filter[small]'],
    ['isInt', { revision: 'last' }, 'filter[revision]'],
    ['isInt', { sizes: { $arrayContains: '1,x' } }, 'filter[sizes][arrayContains]'],
    ['isNumber', { weight: 'heavy' }, 'filter[weight]'],
    ['isNumber', { weight: 'NaN' }, 'filter[weight]'],
    ['isNumber', { ratio: '1e999' }, 'filter[ratio]'],
    ['isBoolean', { active: 'maybe' }, 'filter[active]'],
    ['isBoolean', { active: 'yes' }, 'filter[active]'],
    ['isBoolean', { title: { $isnull: 'maybe' } }, 'filter[title][isnull]'],
    ['isEnum', { status: 'gone' }, 'filter[status]'],
    ['isUuid', { token: 'none' }, 'filter[token]'],
    ['isIso8601', { day: 'today' }, 'filter[day]'],
    ['isIso8601', { day: '2026-02-30' }, 'filter[day]'],
    ['isIso8601', { day: '2026-12' }, 'filter[day]'],
    ['isIso8601', { day: '12/27/2026' }, 'filter[day]'],
    ['isIso8601', { createdAt: { $gte: 'nope' } }, 'filter[createdAt][gte]'],
    ['isIso8601', { createdAt: { $gte: '2026-12-27T25:00:00Z' } }, 'filter[createdAt][gte]'],
    ['isIso8601', { createdAt: { $gte: '1798394092' } }, 'filter[createdAt][gte]'],
    ['isIso8601', { hour: '25:00' }, 'filter[hour]'],
    ['isNumber', { factor: '1e50' }, 'filter[factor]'],
    ['isNumber', { factor: '1e-50' }, 'filter[factor]'],
    ['isArray', { sizes: '1' }, 'filter[sizes]'],
    ['isArray', { sizes: '{1,{2}' }, 'filter[sizes]'],
    ['isInt', { sizes: '{1,x}' }, 'filter[sizes]'],
    ['IsJsonApiFilter', { title: 'a\0' }, 'filter[title]'],
    ['IsJsonApiFilter', { title: { $like: 'a\0' } }, 'filter[title][like]'],
    ['isJson', { labels: 'x' }, 'filter[labels]'],
    ['isInt', { parent: { id: 'first' } }, 'filter[parent.id]'],
    ['isInt', { 'parent.id': 'first' }, 'filter[parent.id]'],
    ['isInt', { $or: [{ title: 'a' }, { id: 'first' }] }, 'filter[id]'],
  ])('answers 422 with %s to %j', (code, filter, parameter) => {
    expect(errorsOf(filter)).toMatchObject([{ status: '422', code, source: { parameter } }]);
  });

  it.each([
    { id: { $like: '1' } },
    { weight: { $like: '1' } },
    { active: { $like: 't' } },
    { status: { $ilike: 'li' } },
    { token: { $like: '0192' } },
    { day: { $like: '2026' } },
    { hour: { $like: '10' } },
    { createdAt: { $like: '2026' } },
    { sizes: { $like: '1' } },
  ])('answers 422 to %j, whose column is not text', (filter) => {
    expect(errorsOf(filter)).toMatchObject([{ status: '422', code: 'IsJsonApiFilter' }]);
  });

  it('says what is wrong, and what the value was', () => {
    expect(errorsOf({ id: { $gte: 'first' } })).toEqual([
      {
        status: '422',
        code: 'isInt',
        title: 'Validation failed',
        detail: "Value 'first' is not valid: it must be an integer.",
        source: { parameter: 'filter[id][gte]' },
        meta: { value: 'first' },
      },
    ]);

    expect(errorsOf({ small: '32768' })).toMatchObject([{ detail: "Value '32768' is not valid: it is out of range." }]);
  });

  it('names isnull to who sends null', () => {
    for (const filter of [{ id: 'null' }, { active: 'null' }, { createdAt: 'null' }, { status: 'null' }]) {
      expect(errorsOf(filter)).toMatchObject([{ detail: expect.stringContaining('isnull') }]);
    }
  });

  it('lists the values of an enum, unless the resource hides the field', () => {
    expect(errorsOf({ status: 'gone' })).toMatchObject([{ detail: expect.stringContaining('draft, live') }]);

    expect(errorsOf({ review: 'gone' })).toMatchObject([{ detail: expect.not.stringContaining('draft') }]);
  });

  it('reports every value that is wrong', () => {
    const errors = errorsOf({ id: { $in: 'a,1,b' }, active: 'maybe' });

    expect(errors.map(({ meta }) => meta)).toEqual([{ value: 'a' }, { value: 'b' }, { value: 'maybe' }]);
  });

  // What is accepted has to be something the database reads.
  it.each([
    { id: '1' },
    { id: '-1' },
    { id: '007' },
    { id: { $in: '1,2' } },
    { id: { $in: '' } },
    { revision: '1' },
    { weight: '1.50' },
    { weight: '-.5e-3' },
    { ratio: '1e300' },
    { active: 'true' },
    { active: '0' },
    { status: { $in: 'draft,live' } },
    { token: '0192f0c2-0000-7000-8000-000000000001' },
    { day: '2026-12-27' },
    { day: '2028-02-29' },
    { createdAt: '2026-12-27' },
    { createdAt: { $gte: '2026-12-27T10:00Z' } },
    { createdAt: { $gte: '2026-12-27T10:00:00.123Z' } },
    { createdAt: { $gte: '2026-12-27T10:00:00-05:00' } },
    { createdAt: { $between: '2026-01-01,2026-12-31' } },
    { hour: '10:00' },
    { hour: '10:00:00.5' },
    { title: 'null' },
    { title: { $like: '1' } },
    { title: { $isnull: 'false' } },
    { title: { $isnull: true } },
    { address: '10.0.0.1' },
    { factor: '0.0' },
    { factor: '1e30' },
    { sizes: '{1,2}' },
    { sizes: '{}' },
    { aliases: String.raw`{a,"b c","d\"e"}` },
    { sizes: { $arrayOverlap: '1,2' } },
    { labels: '{"es":"x"}' },
    { labels: { $valueInAnyKeyLike: 'x' } },
  ])('accepts %j', async (filter) => {
    await expect(manager.getRepository(Sample).find({ where: buildWhere(filter, Sample, manager) })).resolves.toEqual(
      []
    );
  });

  it('checks the size of a number only with the manager, which knows the database', () => {
    expect(() => buildWhere({ id: '2147483648' }, Sample)).not.toThrow();

    expect(() => buildWhere({ id: 'first' }, Sample)).toThrow(HttpException);
  });
});
