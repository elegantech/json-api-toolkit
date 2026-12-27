import {
  type EntityManager,
  Column,
  DeleteDateColumn,
  Entity,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

import { createTestDatabase, type ITestDatabase } from '../test-support/pglite-data-source.js';
import { CrudServiceBase } from './crud-service.base.js';

@Entity('authors')
@JsonApiResource({ resourceType: 'authors' })
class Author {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @DeleteDateColumn()
  deletedAt?: Date | null;

  @ManyToMany(() => Book, (book) => book.authors)
  books?: Relation<Book>[];
}

@Entity('books')
@JsonApiResource({ resourceType: 'books' })
class Book {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  title?: string;

  @ManyToMany(() => Author, (author) => author.books)
  @JoinTable()
  authors?: Relation<Author>[];

  @OneToMany(() => Chapter, (chapter) => chapter.book)
  chapters?: Relation<Chapter>[];
}

@Entity('chapters')
@JsonApiResource({ resourceType: 'chapters' })
class Chapter {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('integer', { nullable: true })
  bookId?: number | null;

  @ManyToOne(() => Book, (book) => book.chapters)
  book?: Relation<Book> | null;
}

class BooksService extends CrudServiceBase<Book> {
  constructor(entityManager: EntityManager) {
    super(entityManager, Book);
  }
}

class AuthorsService extends CrudServiceBase<Author> {
  constructor(entityManager: EntityManager) {
    super(entityManager, Author);
  }
}

const ANA = '0192f0c2-0000-7000-8000-00000000000a';

const BEN = '0192f0c2-0000-7000-8000-00000000000b';

const author = (id: string): { type: string; id: string } => ({ type: 'authors', id });

const book = (id: string): { type: string; id: string } => ({ type: 'books', id });

const chapter = (id: string): { type: string; id: string } => ({ type: 'chapters', id });

describe('CrudServiceBase with to-many members that are already linked', () => {
  let database: ITestDatabase;

  let manager: EntityManager;

  /**
   * Every link, read from the junction table: a soft-deleted author keeps its own.
   */
  const links = async (): Promise<string[]> => {
    const rows = await manager.query<{ booksId: number; authorsId: string }[]>(
      'SELECT "booksId", "authorsId" FROM "books_authors_authors" ORDER BY "booksId", "authorsId"'
    );

    return rows.map(({ booksId, authorsId }) => `${String(booksId)}:${authorsId}`);
  };

  beforeAll(async () => {
    database = await createTestDatabase([Author, Book, Chapter]);

    ({ manager } = database.dataSource);
  });

  // Ana wrote the first book, which has the first chapter.
  beforeEach(async () => {
    await database.clear();

    await manager.insert(Author, [{ id: ANA }, { id: BEN }]);

    await manager.insert(Book, [{ title: 'Ulysses' }, { title: 'Dubliners' }]);

    await manager.insert(Chapter, [{ bookId: 1 }, { bookId: null }]);

    await manager.createQueryBuilder().relation(Book, 'authors').of(1).add(ANA);
  });

  afterAll(() => database.close());

  it('adds the ones that are missing', async () => {
    await new BooksService(manager).addToManyRelationship(1, 'authors', [author(ANA), author(BEN)]);

    await expect(links()).resolves.toEqual([`1:${ANA}`, `1:${BEN}`]);
  });

  it('succeeds when all of them are', async () => {
    await new BooksService(manager).addToManyRelationship(1, 'authors', [author(ANA)]);

    await expect(links()).resolves.toEqual([`1:${ANA}`]);
  });

  it('adds them from the side that does not own the junction table', async () => {
    await new AuthorsService(manager).addToManyRelationship(ANA, 'books', [book('1'), book('2')]);

    await expect(links()).resolves.toEqual([`1:${ANA}`, `2:${ANA}`]);
  });

  it('recognizes a uuid in upper case', async () => {
    await new BooksService(manager).addToManyRelationship(1, 'authors', [
      author(ANA.toUpperCase()),
      author(BEN),
      author(BEN.toUpperCase()),
    ]);

    await expect(links()).resolves.toEqual([`1:${ANA}`, `1:${BEN}`]);
  });

  it('recognizes a soft-deleted one, whose link remains', async () => {
    await manager.softDelete(Author, ANA);

    await new BooksService(manager).addToManyRelationship(1, 'authors', [author(ANA), author(BEN)]);

    await expect(links()).resolves.toEqual([`1:${ANA}`, `1:${BEN}`]);
  });

  it('adds the members of a one-to-many', async () => {
    await new BooksService(manager).addToManyRelationship(1, 'chapters', [chapter('1'), chapter('2')]);

    await expect(manager.countBy(Chapter, { bookId: 1 })).resolves.toBe(2);
  });

  it('adds nothing for an empty list', async () => {
    await new BooksService(manager).addToManyRelationship(1, 'authors', []);

    await expect(links()).resolves.toEqual([`1:${ANA}`]);
  });

  it('keeps the ones a replacement names, also with a uuid in upper case', async () => {
    await new BooksService(manager).replaceToManyRelationship(1, 'authors', [author(ANA.toUpperCase())]);

    await expect(links()).resolves.toEqual([`1:${ANA}`]);
  });

  it('keeps a soft-deleted one that a replacement names', async () => {
    await manager.softDelete(Author, ANA);

    await new BooksService(manager).replaceToManyRelationship(1, 'authors', [author(ANA), author(BEN)]);

    await expect(links()).resolves.toEqual([`1:${ANA}`, `1:${BEN}`]);
  });
});
