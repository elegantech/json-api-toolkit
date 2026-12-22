import 'reflect-metadata';
import { DECORATORS } from '@nestjs/swagger';
import {
  getMetadataStorage,
  IsBoolean,
  IsDefined,
  IsInt,
  IsOptional,
  IsString,
  validateSync,
  ValidationTypes,
} from 'class-validator';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  type Relation,
  RelationId,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { CrudServiceBase } from '#/base/crud-service.base.js';
import type { ClassType, IJsonApiRelationships } from '@elegantech/json-api-core';

import { JSON_API_EXTRA_MODELS_KEY } from '#/constants.js';

import type { JsonApiResourceObjectDto } from './json-api.common.js';

import { JsonApiResourceField } from '../decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import {
  clearJsonApiDtoCache,
  getJsonApiCreateDto,
  getJsonApiResourceObjectDto,
  getJsonApiUpdateDto,
} from './json-api-dto-factory.js';

@JsonApiResource({ resourceType: 'gizmos' })
class Gizmo {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;
}

@JsonApiResource({ resourceType: 'gadgets' })
class Gadget {
  @Column('uuid')
  id?: string;

  // A to-one relation + its `@RelationId` FK mirror column — the shape every
  // related entity uses in this workspace.
  @ManyToOne(() => Gizmo, { nullable: true })
  gizmo?: Relation<Gizmo> | null;

  @RelationId('gizmo')
  @Column('uuid', { nullable: true })
  gizmoId?: string | null;

  @Column('varchar')
  name?: string;
}

// Every column TypeORM maintains itself: the managed timestamps and the
// optimistic-locking version counter.
@JsonApiResource({ resourceType: 'widgets' })
class ManagedWidget {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  name?: string;

  @CreateDateColumn()
  createdAt?: Date;

  @UpdateDateColumn()
  updatedAt?: Date;

  @DeleteDateColumn()
  deletedAt?: Date | null;

  @VersionColumn()
  version?: number;
}

// The field access model end to end, on one resource: a secret nobody reads back,
// a reference fixed at creation, and an attribute computed at read time.
@JsonApiResource({ resourceType: 'accounts' })
class Account {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  name?: string;

  @Column('varchar')
  @JsonApiResourceField({ hidden: true })
  passwordHash?: string;

  @Column('varchar')
  @JsonApiResourceField({ readOnly: 'onUpdate' })
  reference?: string;

  // Validated, but backed by no column: computed at read time, so there is
  // nothing a write document could write it to.
  @IsString()
  displayName?: string;

  // The same three axes on relations: pointed once at creation, then immutable.
  @ManyToOne(() => Gizmo, { nullable: true })
  @JsonApiResourceField({ readOnly: 'onUpdate' })
  origin?: Relation<Gizmo> | null;

  // Served, never written through the API.
  @ManyToOne(() => Gizmo, { nullable: true })
  @JsonApiResourceField({ readOnly: true })
  auditor?: Relation<Gizmo> | null;
}

// The resource-level equivalent of `hidden`, which until now reached the
// serializer and the query enums but never the documents.
@JsonApiResource({ resourceType: 'ledgers', fieldsExclude: ['internalNote'] })
class Ledger {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;

  @Column('varchar')
  internalNote?: string;
}

// Each generated DTO describes its own properties to Swagger through the OpenAPI
// metadata factory — exactly the keys rendered for that schema.
const openApiKeys = (dto: ClassType<unknown>): string[] => {
  const factory = (dto as unknown as { _OPENAPI_METADATA_FACTORY?: () => Record<string, unknown> })
    ._OPENAPI_METADATA_FACTORY;

  return factory ? Object.keys(factory()) : [];
};

interface IOpenApiProperty {
  required?: boolean;
  readOnly?: boolean;
  writeOnly?: boolean;
  type?: () => unknown;
  format?: string;
}

const openApiProperty = (dto: ClassType<unknown>, key: string): IOpenApiProperty | undefined => {
  const factory = (dto as unknown as { _OPENAPI_METADATA_FACTORY?: () => Record<string, IOpenApiProperty> })
    ._OPENAPI_METADATA_FACTORY;

  return factory ? factory()[key] : undefined;
};

/**
 * The nested schemas of a document are not returned by the factory functions — they reach Swagger as the extra models
 * registered alongside the document, and that list is where the tests pick them from (by the suffix each name
 * carries).
 */
const schemaOf = (models: ClassType<unknown>[], suffix: string): ClassType<unknown> => {
  const found = models.find((model) => model.name.endsWith(suffix));

  if (!found) {
    throw new Error(`No ${suffix} among [${models.map((model) => model.name).join(', ')}].`);
  }

  return found;
};

const documentModels = (dto: ClassType<unknown>): ClassType<unknown>[] => {
  const models = (dto as unknown as Record<string, unknown>)[JSON_API_EXTRA_MODELS_KEY];

  return Array.isArray(models) ? (models as ClassType<unknown>[]) : [];
};

/**
 * `attributes` / `relationships` schema of a write document.
 */
const documentSchema = (dto: ClassType<unknown>, suffix: string): ClassType<unknown> =>
  schemaOf(documentModels(dto), suffix);

describe('the resource object — `@RelationId` FK mirrors are not attributes', () => {
  it('omits the FK mirror column from the attributes but keeps plain ones', () => {
    clearJsonApiDtoCache(Gadget);

    const keys = openApiKeys(schemaOf(getJsonApiResourceObjectDto(Gadget).ExtraModels, 'AttributesDto'));

    expect(keys).toContain('name');

    expect(keys).not.toContain('gizmoId');

    expect(keys).not.toContain('id');
  });

  it('surfaces the relation (not its FK mirror) under the relationships', () => {
    clearJsonApiDtoCache(Gadget);

    const keys = openApiKeys(schemaOf(getJsonApiResourceObjectDto(Gadget).ExtraModels, 'RelationshipsDto'));

    expect(keys).toContain('gizmo');

    expect(keys).not.toContain('gizmoId');
  });
});

const relationshipsOf = (dto: ClassType<unknown>): string[] => openApiKeys(documentSchema(dto, 'RelationshipsDto'));

describe('field access on relationships', () => {
  it('declares a relation only in the documents its access allows', () => {
    clearJsonApiDtoCache(Account);

    // `readOnly: 'onUpdate'` — settable when the resource is created...
    expect(relationshipsOf(getJsonApiCreateDto(Account))).toContain('origin');

    // ...and immutable afterwards.
    expect(relationshipsOf(getJsonApiUpdateDto(Account))).not.toContain('origin');

    // `readOnly: true` — accepted by no write document at all.
    expect(relationshipsOf(getJsonApiCreateDto(Account))).not.toContain('auditor');

    expect(relationshipsOf(getJsonApiUpdateDto(Account))).not.toContain('auditor');
  });

  it('keeps both on the served resource object, which only reads', () => {
    clearJsonApiDtoCache(Account);

    const keys = openApiKeys(schemaOf(getJsonApiResourceObjectDto(Account).ExtraModels, 'RelationshipsDto'));

    expect(keys).toEqual(expect.arrayContaining(['origin', 'auditor']));
  });
});

describe('create and update are separate documents', () => {
  it('names each variant after its operation, so two schemas never share a name', () => {
    clearJsonApiDtoCache(Gadget);

    const create = getJsonApiCreateDto(Gadget);

    const update = getJsonApiUpdateDto(Gadget, { relationshipsExclude: ['gizmo'] });

    expect(create.name).toBe('GadgetCreateDto');

    expect(update.name).toBe('GadgetUpdateDto');

    // Swagger indexes schemas by class name: same name, different shape, and one
    // operation ends up documented with the other's body.
    expect(documentSchema(create, 'AttributesDto').name).toBe('GadgetCreateAttributesDto');

    expect(documentSchema(update, 'AttributesDto').name).toBe('GadgetUpdateAttributesDto');

    expect(schemaOf(getJsonApiResourceObjectDto(Gadget).ExtraModels, 'AttributesDto').name).toBe('GadgetAttributesDto');
  });

  it('keeps the relationships each document declares apart', () => {
    clearJsonApiDtoCache(Gadget);

    expect(openApiKeys(documentSchema(getJsonApiCreateDto(Gadget), 'RelationshipsDto'))).toContain('gizmo');

    // A relationship left out of the update document never reaches the service:
    // the pipe runs with `whitelist`, so validation strips it from the body.
    expect(
      openApiKeys(documentSchema(getJsonApiUpdateDto(Gadget, { relationshipsExclude: ['gizmo'] }), 'RelationshipsDto'))
    ).not.toContain('gizmo');
  });
});

// An empty whitelist is a resource saying "none of them", not "no whitelist".
// Read by length, `[]` was falsy and quietly exposed everything — the documents
// that already declared it never applied it.
describe('an empty whitelist means none, not all', () => {
  it('exposes no attributes when the document declares `attributes: []`', () => {
    clearJsonApiDtoCache(Gadget);

    const keys = openApiKeys(documentSchema(getJsonApiUpdateDto(Gadget, { attributes: [] }), 'AttributesDto'));

    expect(keys).toEqual([]);

    // Contrast: no whitelist at all still exposes every column.
    expect(openApiKeys(documentSchema(getJsonApiUpdateDto(Gadget), 'AttributesDto'))).toContain('name');
  });

  it('exposes no relationships when the document declares `relationships: []`', () => {
    clearJsonApiDtoCache(Gadget);

    const keys = openApiKeys(documentSchema(getJsonApiUpdateDto(Gadget, { relationships: [] }), 'RelationshipsDto'));

    expect(keys).toEqual([]);

    // Contrast: no whitelist at all still exposes every relation.
    expect(openApiKeys(documentSchema(getJsonApiUpdateDto(Gadget), 'RelationshipsDto'))).toContain('gizmo');
  });
});

const MANAGED_KEYS = ['createdAt', 'updatedAt', 'deletedAt', 'version'];

describe('ORM-managed columns are read-only', () => {
  it('documents them readOnly on the served resource object', () => {
    clearJsonApiDtoCache(ManagedWidget);

    const AttributesDto = schemaOf(getJsonApiResourceObjectDto(ManagedWidget).ExtraModels, 'AttributesDto');

    for (const key of MANAGED_KEYS) {
      expect(openApiProperty(AttributesDto, key)?.readOnly, key).toBe(true);
    }
  });

  // The `readOnly` flag above is documentation; this is the runtime half. A
  // member the write document does not declare is refused by the pipe, so
  // leaving them out is what stops a client from setting a managed column.
  it('leaves them out of both write documents entirely', () => {
    clearJsonApiDtoCache(ManagedWidget);

    const createKeys = openApiKeys(documentSchema(getJsonApiCreateDto(ManagedWidget), 'AttributesDto'));

    const updateKeys = openApiKeys(documentSchema(getJsonApiUpdateDto(ManagedWidget), 'AttributesDto'));

    for (const key of MANAGED_KEYS) {
      expect(createKeys, key).not.toContain(key);

      expect(updateKeys, key).not.toContain(key);
    }

    expect(createKeys).toContain('name');

    expect(updateKeys).toContain('name');
  });

  it('leaves a plain column writable and carrying no access flag at all', () => {
    clearJsonApiDtoCache(ManagedWidget);

    for (const AttributesDto of [
      schemaOf(getJsonApiResourceObjectDto(ManagedWidget).ExtraModels, 'AttributesDto'),
      documentSchema(getJsonApiCreateDto(ManagedWidget), 'AttributesDto'),
      documentSchema(getJsonApiUpdateDto(ManagedWidget), 'AttributesDto'),
    ]) {
      const property = openApiProperty(AttributesDto, 'name');

      expect(property, AttributesDto.name).toBeDefined();

      expect(property?.readOnly, AttributesDto.name).toBeUndefined();

      expect(property?.writeOnly, AttributesDto.name).toBeUndefined();
    }
  });

  it('types the version counter as a number, not a date-time', () => {
    clearJsonApiDtoCache(ManagedWidget);

    const AttributesDto = schemaOf(getJsonApiResourceObjectDto(ManagedWidget).ExtraModels, 'AttributesDto');

    const version = openApiProperty(AttributesDto, 'version');

    expect(version?.type?.()).toBe(Number);

    expect(version?.format).toBeUndefined();

    // Contrast: a managed timestamp documents as a date-time string.
    expect(openApiProperty(AttributesDto, 'createdAt')?.type?.()).toBe(String);
  });
});

/**
 * The attribute keys of one entity's three documents, in the order a reader thinks about them.
 */
const attributeKeysOf = (entity: ClassType<object>): { read: string[]; create: string[]; update: string[] } => {
  clearJsonApiDtoCache(entity);

  return {
    read: openApiKeys(schemaOf(getJsonApiResourceObjectDto(entity).ExtraModels, 'AttributesDto')),
    create: openApiKeys(documentSchema(getJsonApiCreateDto(entity), 'AttributesDto')),
    update: openApiKeys(documentSchema(getJsonApiUpdateDto(entity), 'AttributesDto')),
  };
};

describe("field access selects each document's attributes", () => {
  it('keeps a plain writable column in all three, with no access flag', () => {
    const keys = attributeKeysOf(Account);

    expect(keys.read).toContain('name');

    expect(keys.create).toContain('name');

    expect(keys.update).toContain('name');
  });

  // `hidden` is about output only: the secret is still set and still changed,
  // it is simply never echoed back — which is exactly OpenAPI's `writeOnly`.
  it('drops a `hidden` attribute from the resource object while keeping it writable', () => {
    const keys = attributeKeysOf(Account);

    expect(keys.read).not.toContain('passwordHash');

    expect(keys.create).toContain('passwordHash');

    expect(keys.update).toContain('passwordHash');
  });

  it('documents a `hidden` attribute as writeOnly on the write documents', () => {
    clearJsonApiDtoCache(Account);

    for (const dto of [getJsonApiCreateDto(Account), getJsonApiUpdateDto(Account)]) {
      const property = openApiProperty(documentSchema(dto, 'AttributesDto'), 'passwordHash');

      expect(property?.writeOnly, dto.name).toBe(true);

      expect(property?.readOnly, dto.name).toBeUndefined();
    }
  });

  it("accepts a `readOnly: 'onUpdate'` attribute on create and refuses it afterwards", () => {
    const keys = attributeKeysOf(Account);

    expect(keys.read).toContain('reference');

    expect(keys.create).toContain('reference');

    expect(keys.update).not.toContain('reference');
  });

  // A computed attribute has no column to write to. The resolver deliberately
  // does not apply that rule — it would make every relation non-writable — so
  // the factory does, where the list is already attributes-only.
  it('serves a computed attribute but accepts it in neither write document', () => {
    const keys = attributeKeysOf(Account);

    expect(keys.read).toContain('displayName');

    expect(keys.create).not.toContain('displayName');

    expect(keys.update).not.toContain('displayName');
  });

  it('documents an attribute no write document accepts as readOnly on the resource object', () => {
    clearJsonApiDtoCache(Account);

    const AttributesDto = schemaOf(getJsonApiResourceObjectDto(Account).ExtraModels, 'AttributesDto');

    expect(openApiProperty(AttributesDto, 'displayName')?.readOnly).toBe(true);

    // `readOnly: 'onUpdate'` still has a create: not read-only.
    expect(openApiProperty(AttributesDto, 'reference')?.readOnly).toBeUndefined();
  });

  it('gives the resource-level `fieldsExclude` the same effect as `hidden`', () => {
    const keys = attributeKeysOf(Ledger);

    expect(keys.read).not.toContain('internalNote');

    expect(keys.create).toContain('internalNote');

    expect(keys.update).toContain('internalNote');

    expect(keys.read).toContain('label');
  });

  // Swagger indexes schemas by class name, so the three attribute DTOs — now
  // genuinely different shapes — must keep three different names.
  it('keeps a distinct schema name per document now that their contents differ', () => {
    clearJsonApiDtoCache(Account);

    const names = [
      schemaOf(getJsonApiResourceObjectDto(Account).ExtraModels, 'AttributesDto').name,
      documentSchema(getJsonApiCreateDto(Account), 'AttributesDto').name,
      documentSchema(getJsonApiUpdateDto(Account), 'AttributesDto').name,
    ];

    expect(names).toEqual(['AccountAttributesDto', 'AccountCreateAttributesDto', 'AccountUpdateAttributesDto']);

    expect(new Set(names).size).toBe(3);
  });
});

@JsonApiResource({ resourceType: 'optional-widgets' })
class OptionalWidget {
  @Column('uuid')
  id?: string;

  /**
   * Optional so it can be omitted on create, but the column does not accept `null`.
   */
  @Column('boolean', { default: false })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  /**
   * The legitimate case: the column does accept `null`.
   */
  @Column('varchar', { nullable: true })
  @IsOptional()
  @IsString()
  note?: string | null;

  /**
   * A required attribute — the pipe already demanded it on create, and an update may still leave it out.
   */
  @Column('int')
  @IsInt()
  size?: number;

  /**
   * Required through `@IsDefined()`, which class-validator handles apart from every other validator.
   */
  @Column('varchar')
  @IsDefined()
  @IsString()
  code?: string;
}

/**
 * Errors from validating some attributes against one of the entity's write documents (the update one unless told
 * otherwise), with the same options the pipe uses: no `skip*Properties`, because any of them would also skip the `null`
 * and hide exactly what is under test.
 *
 * Synchronous on purpose — `validateSync` runs the same validator core as `validate()` over these purely synchronous
 * constraints, and keeps the assertions free of promise plumbing.
 */
const attributeErrors = (
  attributes: Record<string, unknown>,
  getWriteDto: typeof getJsonApiUpdateDto = getJsonApiUpdateDto
): string[] => {
  clearJsonApiDtoCache(OptionalWidget);

  const AttributesDto = documentSchema(getWriteDto(OptionalWidget), 'AttributesDto');

  const dto = Object.assign(new (AttributesDto as new () => Record<string, unknown>)(), attributes);

  return validateSync(dto, { whitelist: true, forbidUnknownValues: false }).map((error) => error.property);
};

type ConditionalCondition = (object: unknown, value: unknown) => boolean;

/**
 * The condition class-validator will consult before running any validator for `propertyName` — i.e. the single
 * constraint of that property's `CONDITIONAL_VALIDATION` metadata, which is what `@IsOptional()` registers and what the
 * hardening replaces on the generated DTO.
 */
const conditionalCondition = (target: ClassType<unknown>, propertyName: string): ConditionalCondition | undefined => {
  const metadata = getMetadataStorage()
    .getTargetValidationMetadatas(target, '', false, false)
    .find((entry) => entry.type === ValidationTypes.CONDITIONAL_VALIDATION && entry.propertyName === propertyName);

  return metadata?.constraints[0] as ConditionalCondition | undefined;
};

// class-validator calls the condition with the whole object and the property's
// own value, and the two implementations at play read different halves of that
// pair — `@IsOptional()` looks the property up on the object, the replacement
// looks at the value. These fixtures keep both halves consistent.
const OMITTED: Record<string, unknown> = {};

const EXPLICIT_NULL: Record<string, unknown> = { enabled: null, note: null };

describe('`null` on a non-nullable column', () => {
  // `@IsOptional()` skips validation on `null` as well as on `undefined`, so
  // without this hardening the value reached the database constraint and
  // surfaced as a 500 instead of a 422.
  it('rejects an explicit null on a non-nullable column', () => {
    expect(attributeErrors({ enabled: null })).toContain('enabled');
  });

  it('still allows omitting that same attribute', () => {
    expect(attributeErrors({ size: 1 })).not.toContain('enabled');
  });

  it('still validates the attribute when a value is sent', () => {
    expect(attributeErrors({ enabled: 'yes', size: 1 })).toContain('enabled');

    expect(attributeErrors({ enabled: true, size: 1 })).not.toContain('enabled');
  });

  it('leaves a nullable column accepting null', () => {
    expect(attributeErrors({ note: null, size: 1 })).not.toContain('note');
  });

  it('does not touch attributes that were never optional', () => {
    expect(attributeErrors({ size: 'big' })).toContain('size');

    expect(attributeErrors({ size: 3 })).not.toContain('size');
  });
});

describe('an update reads a missing attribute as unchanged', () => {
  // JSON:API 1.1: an attribute missing from a `PATCH` keeps its current value,
  // so the update cannot demand what the entity requires on create.
  it('accepts an update without a required attribute', () => {
    expect(attributeErrors({ enabled: true })).not.toContain('size');
  });

  it('still rejects a null on that required attribute', () => {
    expect(attributeErrors({ size: null })).toContain('size');
  });

  it('keeps the attribute required on create', () => {
    expect(attributeErrors({ enabled: true }, getJsonApiCreateDto)).toContain('size');

    expect(attributeErrors({ size: 3 }, getJsonApiCreateDto)).not.toContain('size');
  });

  // class-validator runs `@IsDefined()` only once the conditionals pass, so the
  // added one skips it as well. It is a peer dependency, hence the pin.
  it('lets an update omit an `@IsDefined()` attribute too', () => {
    expect(attributeErrors({ enabled: true })).not.toContain('code');

    expect(attributeErrors({ code: null })).toContain('code');

    expect(attributeErrors({ enabled: true }, getJsonApiCreateDto)).toContain('code');
  });
});

// `class-validator` is a peer dependency here: the consumer picks the version,
// so the metadata shape the hardening rewrites is not pinned by this package.
// These assertions fail loudly if a future version stops matching it, instead
// of letting the behavioural tests above degrade into a silent no-op. They read
// the create document: the update one adds a conditional of its own to every
// attribute, so there the hardened one is no longer the only condition.
describe('the `null` hardening still matches class-validator metadata', () => {
  it('replaces the conditional-validation condition on the generated DTO', () => {
    clearJsonApiDtoCache(OptionalWidget);

    const AttributesDto = documentSchema(getJsonApiCreateDto(OptionalWidget), 'AttributesDto');

    const condition = conditionalCondition(AttributesDto, 'enabled');

    expect(condition, 'no CONDITIONAL_VALIDATION metadata found for `enabled` on the generated DTO').toBeTypeOf(
      'function'
    );

    // The replacement skips `undefined` only, so `null` reaches the validators.
    expect(condition?.(OMITTED, OMITTED.enabled)).toBe(false);

    expect(condition?.(EXPLICIT_NULL, EXPLICIT_NULL.enabled)).toBe(true);
  });

  it('leaves the entity metadata untouched (the DTO copy is what gets patched)', () => {
    clearJsonApiDtoCache(OptionalWidget);

    getJsonApiCreateDto(OptionalWidget);

    const condition = conditionalCondition(OptionalWidget, 'enabled');

    // `@IsOptional()`'s own condition: skip on `null` and on `undefined`.
    expect(condition?.(OMITTED, OMITTED.enabled)).toBe(false);

    expect(condition?.(EXPLICIT_NULL, EXPLICIT_NULL.enabled)).toBe(false);
  });

  it('leaves the condition of a nullable column alone on the DTO too', () => {
    clearJsonApiDtoCache(OptionalWidget);

    const AttributesDto = documentSchema(getJsonApiCreateDto(OptionalWidget), 'AttributesDto');

    const condition = conditionalCondition(AttributesDto, 'note');

    expect(condition?.(EXPLICIT_NULL, EXPLICIT_NULL.note)).toBe(false);
  });
});

/**
 * What `@ApiProperty` recorded for `key` — the source Swagger reads for the classes the factory decorates rather than
 * describing through the metadata factory (the data object, the relationship shapes).
 */
const modelProperty = (dto: ClassType<unknown>, key: string): { required?: boolean; nullable?: boolean } | undefined =>
  Reflect.getMetadata(DECORATORS.API_MODEL_PROPERTIES, dto.prototype as object, key) as
    | { required?: boolean; nullable?: boolean }
    | undefined;

/**
 * What `@ApiProperty` recorded for the `data` member of the `gizmo` relationship in `dto`.
 */
const linkageOf = (dto: ClassType<unknown>): { nullable?: boolean } | undefined => {
  const relationship = openApiProperty(documentSchema(dto, 'RelationshipsDto'), 'gizmo')?.type?.();

  return modelProperty(relationship as ClassType<unknown>, 'data');
};

describe('required relationships', () => {
  it('documents the relationship and its container as required', () => {
    const create = getJsonApiCreateDto(Gadget, { requiredRelationships: ['gizmo'] });

    expect(openApiProperty(documentSchema(create, 'RelationshipsDto'), 'gizmo')?.required).toBe(true);

    expect(modelProperty(documentSchema(create, 'DataDto'), 'relationships')?.required).toBe(true);
  });

  it('leaves both optional without the opt-in', () => {
    clearJsonApiDtoCache(Gadget);

    const create = getJsonApiCreateDto(Gadget);

    expect(openApiProperty(documentSchema(create, 'RelationshipsDto'), 'gizmo')?.required).toBe(false);

    expect(modelProperty(documentSchema(create, 'DataDto'), 'relationships')?.required).toBe(false);
  });

  it('documents the linkage of a required to-one as not nullable', () => {
    clearJsonApiDtoCache(Gadget);

    expect(linkageOf(getJsonApiCreateDto(Gadget, { requiredRelationships: ['gizmo'] }))?.nullable).toBeUndefined();

    expect(linkageOf(getJsonApiCreateDto(Gadget))?.nullable).toBe(true);
  });

  // Access is per operation, so the same key may be fine on one document only.
  it('accepts a relation writable on this operation', () => {
    expect(() => getJsonApiCreateDto(Account, { requiredRelationships: ['origin'] })).not.toThrow();
  });

  // Dropping such a key would leave a requirement nothing enforces — and a
  // mandatory `relationships` object for a member that is not in it.
  it.each([
    ['is not a relation of the entity', () => getJsonApiCreateDto(Gadget, { requiredRelationships: ['gizmoo'] })],
    [
      'is left out by `relationshipsExclude`',
      () => getJsonApiCreateDto(Gadget, { relationshipsExclude: ['gizmo'], requiredRelationships: ['gizmo'] }),
    ],
    [
      'is left out by the `relationships` whitelist',
      () => getJsonApiCreateDto(Gadget, { relationships: [], requiredRelationships: ['gizmo'] }),
    ],
    ['is not creatable', () => getJsonApiCreateDto(Account, { requiredRelationships: ['auditor'] })],
    ['is not updatable', () => getJsonApiUpdateDto(Account, { requiredRelationships: ['origin'] })],
    [
      'is not a key of `relationshipsMap`',
      () => getJsonApiCreateDto(Gadget, { relationshipsMap: {}, requiredRelationships: ['gizmo'] }),
    ],
  ])('throws when the key %s', (_reason, build) => {
    expect(build).toThrow(/requires "(gizmoo|gizmo|auditor|origin)", which it does not declare/);
  });
});

describe('the declared type of a write document', () => {
  interface IWriteGadgetDocument {
    data: {
      type: string;
      id?: string;
      attributes?: Pick<Gadget, 'name'>;
      relationships?: IJsonApiRelationships;
    };
  }

  class CreateGadgetDto extends getJsonApiCreateDto<IWriteGadgetDocument>(Gadget) {}

  class UpdateGadgetDto extends getJsonApiUpdateDto<IWriteGadgetDocument>(Gadget) {}

  it('types what a handler reads from the body', () => {
    expectTypeOf<CreateGadgetDto['data']>().toEqualTypeOf<IWriteGadgetDocument['data']>();

    expectTypeOf<UpdateGadgetDto['data']>().toEqualTypeOf<IWriteGadgetDocument['data']>();
  });

  it('is a body the service takes', () => {
    type Service = CrudServiceBase<Gadget>;

    expectTypeOf<CreateGadgetDto>().toExtend<Parameters<Service['create']>[0]>();

    expectTypeOf<UpdateGadgetDto>().toExtend<Parameters<Service['update']>[1]>();
  });

  it('is only `type` and `id` when none is declared', () => {
    class CreateBareGadgetDto extends getJsonApiCreateDto(Gadget) {}

    class UpdateBareGadgetDto extends getJsonApiUpdateDto(Gadget) {}

    expectTypeOf<CreateBareGadgetDto['data']>().toEqualTypeOf<JsonApiResourceObjectDto>();

    expectTypeOf<UpdateBareGadgetDto['data']>().toEqualTypeOf<JsonApiResourceObjectDto>();
  });

  it('does not change the document', () => {
    expect(getJsonApiCreateDto<IWriteGadgetDocument>(Gadget)).toBe(getJsonApiCreateDto(Gadget));

    expect(getJsonApiUpdateDto<IWriteGadgetDocument>(Gadget)).toBe(getJsonApiUpdateDto(Gadget));
  });
});
