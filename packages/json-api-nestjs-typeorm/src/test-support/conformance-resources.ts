import { IsInt, IsOptional, IsString } from 'class-validator';
import {
  Column,
  CreateDateColumn,
  type DataSource,
  Entity,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  RelationId,
  UpdateDateColumn,
} from 'typeorm';

// Through `#/`, like everything the conformance application takes from this package: one copy of it, the built one.
import { JsonApiResourceField } from '#/decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

@Entity('images')
@JsonApiResource({ resourceType: 'images' })
export class Image {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  @IsString()
  src?: string;
}

@Entity('people')
@JsonApiResource({ resourceType: 'people' })
export class Person {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @Column('varchar')
  @IsString()
  name?: string;

  @ManyToOne(() => Image)
  avatar?: Relation<Image> | null;

  @OneToMany(() => Article, (article) => article.author)
  articles?: Relation<Article>[];
}

@Entity('tags')
@JsonApiResource({ resourceType: 'tags' })
export class Tag {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  @IsString()
  label?: string;
}

@Entity('articles')
@JsonApiResource({ resourceType: 'articles' })
export class Article {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  @IsString()
  title?: string;

  @Column('integer', { default: 0 })
  @IsInt()
  @IsOptional()
  views?: number;

  @CreateDateColumn()
  createdAt?: Date;

  @UpdateDateColumn()
  updatedAt?: Date;

  @ManyToOne(() => Person, (person) => person.articles)
  author?: Relation<Person> | null;

  // The linkage of this one is served without loading it, from the foreign key.
  @ManyToOne(() => Person)
  @JsonApiResourceField({ readOnly: 'onUpdate' })
  editor?: Relation<Person> | null;

  @RelationId('editor')
  editorId?: string | null;

  @OneToMany(() => Comment, (comment) => comment.article)
  comments?: Relation<Comment>[];

  @ManyToMany(() => Tag)
  @JoinTable()
  tags?: Relation<Tag>[];
}

@Entity('comments')
@JsonApiResource({ resourceType: 'comments' })
export class Comment {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  @IsString()
  body?: string;

  @ManyToOne(() => Article, (article) => article.comments)
  article?: Relation<Article> | null;

  // Loaded with every comment, whether the client asks for it or not.
  @ManyToOne(() => Person, { eager: true })
  author?: Relation<Person> | null;
}

@Entity('categories')
@JsonApiResource({ resourceType: 'categories' })
export class Category {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  @IsString()
  name?: string;

  @ManyToOne(() => Category)
  parent?: Relation<Category> | null;

  // A foreign key that is a column as well, which a query can select by name.
  @RelationId('parent')
  @Column('integer', { nullable: true })
  parentId?: number | null;
}

export const CONFORMANCE_ENTITIES = [Image, Person, Tag, Article, Comment, Category];

/**
 * Has an avatar and wrote articles 1 and 3.
 */
export const ANA = '0192f0c2-0000-7000-8000-000000000001';

/**
 * Has no avatar and wrote no article.
 */
export const BEN = '0192f0c2-0000-7000-8000-000000000002';

/**
 * A well-formed id no person has.
 */
export const NOBODY = '0192f0c2-0000-7000-8000-00000000ffff';

/**
 * An integer id no resource has.
 */
export const MISSING_ID = '999';

/**
 * Fills a cleared database. Integer ids follow the order of each list, starting at 1.
 */
export const seedConformanceData = async ({ manager }: DataSource): Promise<void> => {
  await manager.insert(Image, [{ src: 'ana.png' }]);

  await manager.insert(Person, [
    { id: ANA, name: 'Ana', avatar: { id: 1 } },
    { id: BEN, name: 'Ben' },
  ]);

  await manager.insert(Tag, [{ label: 'news' }, { label: 'tech' }, { label: 'draft' }]);

  // The second one has no author, editor, comments or tags.
  await manager.insert(Article, [
    { title: 'Ulysses', views: 10, author: { id: ANA }, editor: { id: BEN } },
    { title: 'Dubliners', views: 30 },
    { title: 'Exiles', views: 10, author: { id: ANA } },
  ]);

  await manager.createQueryBuilder().relation(Article, 'tags').of(1).add([1, 2]);

  await manager.insert(Comment, [
    { body: 'First!', article: { id: 1 }, author: { id: ANA } },
    { body: 'Second.', article: { id: 1 }, author: { id: BEN } },
  ]);

  await manager.insert(Category, [{ name: 'Books' }]);

  await manager.insert(Category, [{ name: 'Novels', parent: { id: 1 } }]);
};
