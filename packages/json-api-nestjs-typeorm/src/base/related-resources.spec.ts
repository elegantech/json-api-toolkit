import type { HttpException } from '@nestjs/common';

import {
  type EntityManager,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { IJsonApiRelationships } from '@elegantech/json-api-core';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

import { isEntityNotFoundError } from '../filters/json-api-entity-not-found-exception.filter.js';
import {
  ANA,
  Article,
  BEN,
  CONFORMANCE_ENTITIES,
  MISSING_ID,
  NOBODY,
  Person,
  seedConformanceData,
} from '../test-support/conformance-resources.js';
import { createTestDatabase, type ITestDatabase } from '../test-support/pglite-data-source.js';
import { CrudServiceBase } from './crud-service.base.js';
import { isForeignKeyViolation } from './related-resources.js';

class ArticlesService extends CrudServiceBase<Article> {
  constructor(entityManager: EntityManager) {
    super(entityManager, Article);
  }
}

/**
 * Sets the editor itself, to a person that does not exist.
 */
class MisconfiguredArticlesService extends ArticlesService {
  protected override async beforeCreate(article: Article): Promise<void> {
    article.editor = { id: NOBODY };
  }
}

class PeopleService extends CrudServiceBase<Person> {
  constructor(entityManager: EntityManager) {
    super(entityManager, Person);
  }
}

const person = (id: string): IJsonApiRelationships[string] => ({ data: { type: 'people', id } });

const tag = (id: string): { type: string; id: string } => ({ type: 'tags', id });

const article = (relationships: IJsonApiRelationships) => ({
  data: { type: 'articles', attributes: { title: 'Chamber Music' }, relationships },
});

// The foreign key of the boxes and the label of a shelf is on the other side.
@Entity('shelves')
@JsonApiResource({ resourceType: 'shelves' })
class Shelf {
  @PrimaryGeneratedColumn()
  id?: number;

  @OneToMany(() => Box, (box) => box.shelf, { cascade: true })
  boxes?: Relation<Box>[];

  @OneToOne(() => Label, (label) => label.shelf)
  label?: Relation<Label> | null;

  @ManyToMany(() => Sticker, { cascade: true })
  @JoinTable()
  stickers?: Relation<Sticker>[];
}

@Entity('stickers')
@JsonApiResource({ resourceType: 'stickers' })
class Sticker {
  @PrimaryGeneratedColumn()
  id?: number;
}

@Entity('boxes')
@JsonApiResource({ resourceType: 'boxes' })
class Box {
  @PrimaryGeneratedColumn()
  id?: number;

  @ManyToOne(() => Shelf, (shelf) => shelf.boxes)
  shelf?: Relation<Shelf> | null;
}

@Entity('labels')
@JsonApiResource({ resourceType: 'labels' })
class Label {
  @PrimaryGeneratedColumn()
  id?: number;

  @OneToOne(() => Shelf, (shelf) => shelf.label)
  @JoinColumn()
  shelf?: Relation<Shelf> | null;
}

class ShelvesService extends CrudServiceBase<Shelf> {
  constructor(entityManager: EntityManager) {
    super(entityManager, Shelf);
  }
}

const box = (id: string): { type: string; id: string } => ({ type: 'boxes', id });

const label = (id: string): IJsonApiRelationships[string] => ({ data: { type: 'labels', id } });

const shelf = (relationships: IJsonApiRelationships) => ({ data: { type: 'shelves', relationships } });

const failure = (name: string, driverError: unknown): Error =>
  Object.assign(new Error('Failed'), { name, driverError });

const rejection = async (operation: Promise<unknown>): Promise<unknown> =>
  operation.then(
    () => {},
    (error: unknown) => error
  );

const expectMissing = async (operation: Promise<unknown>, pointers: string[]): Promise<void> => {
  const refusal = (await rejection(operation)) as HttpException;

  expect(refusal.getStatus()).toBe(404);

  expect(refusal.getResponse()).toMatchObject({ errors: pointers.map((pointer) => ({ source: { pointer } })) });
};

describe('CrudServiceBase with a related resource that does not exist', () => {
  let database: ITestDatabase;

  let manager: EntityManager;

  beforeAll(async () => {
    database = await createTestDatabase(CONFORMANCE_ENTITIES);

    ({ manager } = database.dataSource);
  });

  beforeEach(async () => {
    await database.clear();

    await seedConformanceData(database.dataSource);
  });

  afterAll(() => database.close());

  it('answers 404 with one error for each of them', async () => {
    const relationships = {
      author: person(NOBODY),
      editor: person(BEN),
      tags: { data: [tag('1'), tag(MISSING_ID), tag('2'), tag('998')] },
    };

    const refusal = (await rejection(new ArticlesService(manager).create(article(relationships)))) as HttpException;

    expect(refusal.getStatus()).toBe(404);

    expect(refusal.getResponse()).toEqual({
      errors: [
        ['author', NOBODY, '/data/relationships/author/data/id'],
        ['tags', MISSING_ID, '/data/relationships/tags/data/1/id'],
        ['tags', '998', '/data/relationships/tags/data/3/id'],
      ].map(([name, id, pointer]) => ({
        status: '404',
        code: 'json-api/RELATED_RESOURCE_NOT_FOUND',
        title: 'Not Found',
        detail: `Relationship "${name}" names a resource that does not exist: '${id}'.`,
        source: { pointer },
      })),
    });
  });

  it('reports an id the key cannot hold next to the ones no resource has', async () => {
    const data = [tag('1'), tag(MISSING_ID), tag('99999999999999')];

    const refusal = (await rejection(
      new ArticlesService(manager).create(article({ tags: { data } }))
    )) as HttpException;

    expect(refusal.getStatus()).toBe(404);

    expect(refusal.getResponse()).toMatchObject({
      errors: [
        { source: { pointer: '/data/relationships/tags/data/1/id' } },
        { source: { pointer: '/data/relationships/tags/data/2/id' } },
      ],
    });
  });

  it('reports an id the key cannot hold in a to-one relationship', async () => {
    const refusal = (await rejection(
      new PeopleService(manager).update(ANA, {
        data: {
          type: 'people',
          id: ANA,
          relationships: { avatar: { data: { type: 'images', id: '99999999999999' } } },
        },
      })
    )) as HttpException;

    expect(refusal.getStatus()).toBe(404);

    expect(refusal.getResponse()).toMatchObject({
      errors: [{ source: { pointer: '/data/relationships/avatar/data/id' } }],
    });
  });

  it('reports an id the key cannot hold in a one-to-many, which has no foreign key to violate', async () => {
    const refusal = (await rejection(
      new ArticlesService(manager).addToManyRelationship(1, 'comments', [{ type: 'comments', id: '99999999999999' }])
    )) as HttpException;

    expect(refusal.getStatus()).toBe(404);

    expect(refusal.getResponse()).toMatchObject({ errors: [{ source: { pointer: '/data/0/id' } }] });
  });

  // PostgreSQL gives both the same SQLSTATE.
  it('does not take an attribute out of range for a missing resource', async () => {
    const body = article({ tags: { data: [tag('1')] } });

    const refusal = await rejection(
      new ArticlesService(manager).create({
        data: { ...body.data, attributes: { title: 'Chamber Music', views: 99_999_999_999_999 } },
      })
    );

    expect(refusal).toMatchObject({ name: 'QueryFailedError', driverError: { code: '22003' } });
  });

  it('keeps the violation as the cause', async () => {
    const refusal = await rejection(new ArticlesService(manager).create(article({ author: person(NOBODY) })));

    expect(isForeignKeyViolation((refusal as HttpException).cause)).toBe(true);
  });

  it('does not report a uuid in upper case as missing', async () => {
    const relationships = { author: person(ANA.toUpperCase()), editor: person(NOBODY) };

    const refusal = (await rejection(new ArticlesService(manager).create(article(relationships)))) as HttpException;

    expect(refusal.getResponse()).toMatchObject({
      errors: [{ source: { pointer: '/data/relationships/editor/data/id' } }],
    });
  });

  // The client did nothing wrong, so the application has to hear about it.
  it('leaves a violation the document did not cause as it is', async () => {
    const service = new MisconfiguredArticlesService(manager);

    expect(isForeignKeyViolation(await rejection(service.create(article({ author: person(ANA) }))))).toBe(true);

    expect(isForeignKeyViolation(await rejection(service.create(article({}))))).toBe(true);
  });

  it('leaves the violation of a delete as it is', async () => {
    const refusal = await rejection(new PeopleService(manager).remove(ANA));

    expect(isForeignKeyViolation(refusal)).toBe(true);
  });

  it('answers 404 inside a transaction of the application, which can go on', async () => {
    await manager.transaction(async (transactional) => {
      const service = new ArticlesService(transactional);

      const refusal = await rejection(service.create(article({ author: person(NOBODY) })));

      expect((refusal as HttpException).getStatus()).toBe(404);

      await expect(service.create(article({ author: person(ANA) }))).resolves.toMatchObject({ id: expect.any(Number) });
    });
  });

  it('leaves the members of a replacement it refuses there as they were', async () => {
    await manager.transaction(async (transactional) => {
      const service = new ArticlesService(transactional);

      const refusal = await rejection(service.replaceToManyRelationship(1, 'tags', [tag('3'), tag(MISSING_ID)]));

      expect((refusal as HttpException).getStatus()).toBe(404);

      await expect(service.fetchToManyRelationship(1, 'tags')).resolves.toEqual({ data: [tag('1'), tag('2')] });
    });
  });

  // This write has no transaction of its own to roll back to, so nothing can be looked up after it.
  it('reports the violation when it aborted the transaction of the application', async () => {
    const refusal = await rejection(
      manager.transaction((transactional) =>
        new ArticlesService(transactional).addToManyRelationship(1, 'tags', [tag(MISSING_ID)])
      )
    );

    expect(isForeignKeyViolation(refusal)).toBe(true);
  });

  it('still answers that the resource itself does not exist', async () => {
    const refusal = await rejection(
      new ArticlesService(manager).update(MISSING_ID, article({ author: person(NOBODY) }))
    );

    expect(isEntityNotFoundError(refusal)).toBe(true);
  });
});

describe('CrudServiceBase with a related resource the database would not miss', () => {
  let database: ITestDatabase;

  let manager: EntityManager;

  const readBoxes = async (): Promise<string[]> => {
    const { data } = await new ShelvesService(manager).fetchToManyRelationship(1, 'boxes');

    return data.map(({ id }) => id).toSorted();
  };

  beforeAll(async () => {
    database = await createTestDatabase([Shelf, Box, Label, Sticker]);

    ({ manager } = database.dataSource);
  });

  // One shelf, which has the first of two boxes and the only label.
  beforeEach(async () => {
    await database.clear();

    await manager.save(Shelf, {});

    await manager.insert(Box, [{ shelf: { id: 1 } }, { shelf: null }]);

    await manager.insert(Label, [{ shelf: { id: 1 } }]);
  });

  afterAll(() => database.close());

  it('refuses to create a resource that names one, and inserts nothing', async () => {
    await expectMissing(
      new ShelvesService(manager).create(
        shelf({ boxes: { data: [box('2'), box(MISSING_ID)] }, label: label(MISSING_ID) })
      ),
      ['/data/relationships/boxes/data/1/id', '/data/relationships/label/data/id']
    );

    await expect(manager.count(Shelf)).resolves.toBe(1);

    await expect(manager.count(Box)).resolves.toBe(2);
  });

  it('does not insert the missing resource through a cascade', async () => {
    const data = [{ type: 'stickers', id: MISSING_ID }];

    await expectMissing(new ShelvesService(manager).create(shelf({ stickers: { data } })), [
      '/data/relationships/stickers/data/0/id',
    ]);

    await expect(manager.count(Sticker)).resolves.toBe(0);
  });

  it('refuses to update a resource that names one, and keeps what was linked', async () => {
    const service = new ShelvesService(manager);

    const body = shelf({ boxes: { data: [box('2'), box(MISSING_ID)] } });

    await expectMissing(service.update(1, { data: { ...body.data, id: '1' } }), [
      '/data/relationships/boxes/data/1/id',
    ]);

    await expect(readBoxes()).resolves.toEqual(['1']);
  });

  it('refuses a replacement and an addition, and keeps what was linked', async () => {
    const service = new ShelvesService(manager);

    await expectMissing(service.replaceToManyRelationship(1, 'boxes', [box(MISSING_ID)]), ['/data/0/id']);

    await expectMissing(service.addToManyRelationship(1, 'boxes', [box('2'), box(MISSING_ID)]), ['/data/1/id']);

    await expect(readBoxes()).resolves.toEqual(['1']);
  });

  it('refuses a one-to-one', async () => {
    const body = shelf({ label: label(MISSING_ID) });

    await expectMissing(new ShelvesService(manager).update(1, { data: { ...body.data, id: '1' } }), [
      '/data/relationships/label/data/id',
    ]);

    await expect(manager.countBy(Label, { shelf: { id: 1 } })).resolves.toBe(1);
  });

  it('links the ones that exist', async () => {
    const service = new ShelvesService(manager);

    await service.replaceToManyRelationship(1, 'boxes', [box('2')]);

    await expect(readBoxes()).resolves.toEqual(['2']);

    await service.addToManyRelationship(1, 'boxes', [box('1')]);

    await expect(readBoxes()).resolves.toEqual(['1', '2']);
  });

  it('still answers first that the resource itself does not exist', async () => {
    const body = shelf({ boxes: { data: [box(MISSING_ID)] } });

    const refusal = await rejection(
      new ShelvesService(manager).update(MISSING_ID, { data: { ...body.data, id: MISSING_ID } })
    );

    expect(isEntityNotFoundError(refusal)).toBe(true);
  });
});

describe('isForeignKeyViolation', () => {
  it('recognizes only a failed query with the code of a foreign key violation', () => {
    expect(isForeignKeyViolation(failure('QueryFailedError', { code: '23503' }))).toBe(true);

    expect(isForeignKeyViolation(failure('QueryFailedError', { code: '23505' }))).toBe(false);

    expect(isForeignKeyViolation(failure('QueryFailedError', null))).toBe(false);

    expect(isForeignKeyViolation(failure('Error', { code: '23503' }))).toBe(false);

    expect(isForeignKeyViolation({ name: 'QueryFailedError', driverError: { code: '23503' } })).toBe(false);
  });
});
