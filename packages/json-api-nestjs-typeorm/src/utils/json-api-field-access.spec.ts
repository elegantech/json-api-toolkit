import 'reflect-metadata';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  type Relation,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResourceField } from '../decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { resolveJsonApiFieldAccess } from './json-api-field-access.js';

@JsonApiResource({ resourceType: 'authors' })
class Author {
  @Column('uuid')
  id?: string;
}

@JsonApiResource({ resourceType: 'articles' })
class Article {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  title?: string;

  // A relation carries no column metadata, and neither does a computed
  // attribute — auto-detection leaves both alone.
  @ManyToOne(() => Author, { nullable: true })
  author?: Relation<Author> | null;

  @Column('varchar')
  @JsonApiResourceField({ hidden: true })
  passwordHash?: string;

  // The query axes: independent of `hidden` and of each other. Nothing in TypeORM's
  // metadata implies either, so a declaration is their only source.
  @Column('int')
  @JsonApiResourceField({ filterable: false })
  internalScore?: number;

  @Column('varchar')
  @JsonApiResourceField({ sortable: false })
  biography?: string;

  // A genuinely secret column states all three: `hidden` alone would leave the value
  // probeable through `filter` and its ordering observable through `sort`.
  @Column('varchar')
  @JsonApiResourceField({ hidden: true, filterable: false, sortable: false })
  recoveryToken?: string;

  @Column('varchar')
  @JsonApiResourceField({ readOnly: true })
  slug?: string;

  @Column('varchar')
  @JsonApiResourceField({ readOnly: 'onUpdate' })
  reference?: string;

  // Write-once secret: accepted on create, never echoed back, never changed.
  @Column('varchar')
  @JsonApiResourceField({ hidden: true, readOnly: 'onUpdate' })
  apiKey?: string;

  @CreateDateColumn()
  createdAt?: Date;

  @UpdateDateColumn()
  updatedAt?: Date;

  @DeleteDateColumn()
  deletedAt?: Date | null;

  @VersionColumn()
  version?: number;

  // TypeORM: "you'll be able to write this value only when you first insert the
  // object" — immutability, not unwritability. `update` lives on `ColumnOptions`,
  // reachable only through the options-object form of `@Column`.
  @Column({ type: 'uuid', update: false })
  tenantId?: string;
}

// An explicit declaration stacked on top of an ORM-managed column.
@JsonApiResource({ resourceType: 'audited-things' })
class AuditedThing {
  @Column('uuid')
  id?: string;

  @DeleteDateColumn()
  @JsonApiResourceField({ hidden: true })
  deletedAt?: Date | null;
}

// The resource-level equivalent of `hidden`, kept working alongside the decorator.
@JsonApiResource({ resourceType: 'ledgers', fieldsExclude: ['internalNote'] })
class Ledger {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  internalNote?: string;
}

class ImportableBase {
  @Column('uuid')
  @JsonApiResourceField({ readOnly: true })
  importBatchId?: string;
}

@JsonApiResource({ resourceType: 'invoices' })
class Invoice extends ImportableBase {
  @Column('uuid')
  id?: string;
}

// A subclass restating a property its base already declared. `Reflect.getMetadata`
// returns the nearest declaration and stops, so the base's options are replaced,
// never merged — see the decorator's JSDoc for why that is the decided behaviour.
class PublishableBase {
  @Column('varchar')
  @JsonApiResourceField({ readOnly: true })
  origin?: string;

  @CreateDateColumn()
  @JsonApiResourceField({ hidden: true })
  createdAt?: Date;
}

@JsonApiResource({ resourceType: 'publications' })
class Publication extends PublishableBase {
  @Column('uuid')
  id?: string;

  // `declare` because the redeclaration is about the decorator, not the field:
  // it keeps TypeScript from emitting a subclass field that would shadow the
  // base one, while the decorator still runs against the subclass.
  @JsonApiResourceField({ hidden: true })
  declare origin?: string;

  @JsonApiResourceField({ readOnly: 'onUpdate' })
  declare createdAt?: Date;
}

// No TypeORM metadata at all: the decorator is the only source.
@JsonApiResource({ resourceType: 'health-checks' })
class HealthCheck {
  @JsonApiResourceField({ readOnly: true })
  status?: string;

  label?: string;
}

describe('resolveJsonApiFieldAccess', () => {
  it('defaults a plain column to readable, creatable and updatable', () => {
    expect(resolveJsonApiFieldAccess(Article, 'title')).toEqual({
      readable: true,
      creatable: true,
      updatable: true,
      filterable: true,
      sortable: true,
    });
  });

  it('leaves a property without column metadata untouched, so relations stay writable', () => {
    expect(resolveJsonApiFieldAccess(Article, 'author')).toEqual({
      readable: true,
      creatable: true,
      updatable: true,
      filterable: true,
      sortable: true,
    });
  });

  it('makes a `hidden` field unreadable while keeping it writable, filterable and sortable', () => {
    expect(resolveJsonApiFieldAccess(Article, 'passwordHash')).toEqual({
      readable: false,
      creatable: true,
      updatable: true,
      filterable: true,
      sortable: true,
    });
  });

  it('refuses a `filterable: false` field in `filter` and leaves every other axis alone', () => {
    expect(resolveJsonApiFieldAccess(Article, 'internalScore')).toEqual({
      readable: true,
      creatable: true,
      updatable: true,
      filterable: false,
      sortable: true,
    });
  });

  it('refuses a `sortable: false` field in `sort` and leaves every other axis alone', () => {
    expect(resolveJsonApiFieldAccess(Article, 'biography')).toEqual({
      readable: true,
      creatable: true,
      updatable: true,
      filterable: true,
      sortable: false,
    });
  });

  it('closes the whole query surface only when the field declares all three axes', () => {
    expect(resolveJsonApiFieldAccess(Article, 'recoveryToken')).toEqual({
      readable: false,
      creatable: true,
      updatable: true,
      filterable: false,
      sortable: false,
    });
  });

  it('makes a `readOnly: true` field unwritable while keeping it readable', () => {
    expect(resolveJsonApiFieldAccess(Article, 'slug')).toEqual({
      readable: true,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it("makes a `readOnly: 'onUpdate'` field creatable but immutable afterwards", () => {
    expect(resolveJsonApiFieldAccess(Article, 'reference')).toEqual({
      readable: true,
      creatable: true,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('combines `hidden` with `readOnly` on the same declaration', () => {
    expect(resolveJsonApiFieldAccess(Article, 'apiKey')).toEqual({
      readable: false,
      creatable: true,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('detects `@CreateDateColumn` as read-only', () => {
    expect(resolveJsonApiFieldAccess(Article, 'createdAt')).toEqual({
      readable: true,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('detects `@UpdateDateColumn` as read-only', () => {
    expect(resolveJsonApiFieldAccess(Article, 'updatedAt')).toEqual({
      readable: true,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('detects `@DeleteDateColumn` as read-only', () => {
    expect(resolveJsonApiFieldAccess(Article, 'deletedAt')).toEqual({
      readable: true,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('detects `@VersionColumn` as read-only', () => {
    expect(resolveJsonApiFieldAccess(Article, 'version')).toEqual({
      readable: true,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('detects `@Column({ update: false })` as immutable after create', () => {
    expect(resolveJsonApiFieldAccess(Article, 'tenantId')).toEqual({
      readable: true,
      creatable: true,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('combines an explicit declaration restrictively with auto-detection', () => {
    expect(resolveJsonApiFieldAccess(AuditedThing, 'deletedAt')).toEqual({
      readable: false,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('honours the resource-level `fieldsExclude` as the equivalent of `hidden`, query axes untouched', () => {
    expect(resolveJsonApiFieldAccess(Ledger, 'internalNote')).toEqual({
      readable: false,
      creatable: true,
      updatable: true,
      filterable: true,
      sortable: true,
    });
  });

  it('resolves a declaration inherited from a base class', () => {
    expect(resolveJsonApiFieldAccess(Invoice, 'importBatchId')).toEqual({
      readable: true,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  // Pinned behaviour, not an accident: a redeclaration replaces the base's
  // options wholesale. A subclass that wants the parent's restriction too states
  // both members — `{ hidden: true, readOnly: true }` — at its own declaration.
  it('lets a subclass declaration replace the base declaration instead of merging with it', () => {
    expect(resolveJsonApiFieldAccess(PublishableBase, 'origin')).toEqual({
      readable: true,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });

    // The base's `readOnly: true` is gone: what the subclass declares is all of it.
    expect(resolveJsonApiFieldAccess(Publication, 'origin')).toEqual({
      readable: false,
      creatable: true,
      updatable: true,
      filterable: true,
      sortable: true,
    });
  });

  // Why replacing is safe: auto-detection is a separate pass, so it survives
  // whatever the subclass restates — a redeclaration can never contradict TypeORM.
  it('keeps applying an ORM-detected restriction on the subclass despite a redeclaration', () => {
    expect(resolveJsonApiFieldAccess(Publication, 'createdAt')).toEqual({
      // The base's `hidden: true` was replaced…
      readable: true,
      // …but `@CreateDateColumn` still resolves through the hierarchy, and the
      // subclass' weaker `readOnly: 'onUpdate'` cannot give the create back.
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('uses the decorator as the only source on a plain, non-entity resource class', () => {
    expect(resolveJsonApiFieldAccess(HealthCheck, 'status')).toEqual({
      readable: true,
      creatable: false,
      updatable: false,
      filterable: true,
      sortable: true,
    });
  });

  it('defaults every undeclared property of a plain resource class to fully accessible', () => {
    expect(resolveJsonApiFieldAccess(HealthCheck, 'label')).toEqual({
      readable: true,
      creatable: true,
      updatable: true,
      filterable: true,
      sortable: true,
    });
  });
});
