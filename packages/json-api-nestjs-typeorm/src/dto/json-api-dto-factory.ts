import type { Type } from '@nestjs/common';
import type { RelationMetadataArgs } from 'typeorm/metadata-args/RelationMetadataArgs.js';

import { PickType } from '@nestjs/mapped-types';
import { ApiProperty } from '@nestjs/swagger';
import { Type as TransformType } from 'class-transformer';
import { Allow, getMetadataStorage, IsObject, ValidateIf, ValidateNested, ValidationTypes } from 'class-validator';
import { getMetadataArgsStorage } from 'typeorm';

import type { ClassType, IJsonApiFieldAccess } from '@elegantech/json-api-core';

import { JSON_API_EXTRA_MODELS_KEY } from '#/constants.js';
import {
  findEntityColumnMetadata,
  getEntityColumnKeys,
  getEntityRelationsMetadata,
  isTypeOrmEntityClass,
} from '#/entity/entity-introspection.js';
import { getRelationIdMirrorMap } from '#/entity/entity-metadata.js';
import { Nested } from '#/utils/class-validator-decorators.js';
import { resolveJsonApiFieldAccess } from '#/utils/json-api-field-access.js';
import { markJsonApiFields, markJsonApiObject } from '#/utils/json-api-members.js';
import { getJsonApiResourceMetadata } from '#/utils/json-api-resource-type.js';

import {
  documentedMetadataFactory,
  getDeclaredFieldDocumentation,
  type IJsonApiFieldDocumentation,
  OPENAPI_METADATA_FACTORY,
} from './json-api-field-documentation.js';
import {
  allowJsonApiMembers,
  buildJsonApiResourceIdentifierDtoClass,
  buildJsonApiResourceObjectDtoClass,
  buildToManyRelationshipDtoClass,
  buildToOneRelationshipDtoClass,
  DOCUMENT_MEMBERS,
  type JsonApiResourceIdentifierDto,
  type JsonApiResourceObjectDto,
  refuseReadOnlyFields,
  RESOURCE_OBJECT_MEMBERS,
} from './json-api.common.js';

const JSON_API_EMPTY_DTO = '__jsonApiEmpty';

interface ISwaggerTypeInfo {
  type: ClassType<unknown> | StringConstructor | NumberConstructor | BooleanConstructor;
  format?: string;
}

interface IOpenApiPropertyMetadata extends IJsonApiFieldDocumentation {
  required: boolean;
  type: () => unknown;
  readOnly?: boolean;
  writeOnly?: boolean;
}

interface IOpenApiFactoryHost {
  [OPENAPI_METADATA_FACTORY]?: () => Record<string, IOpenApiPropertyMetadata>;
}

interface IExtraModelsHost {
  [JSON_API_EXTRA_MODELS_KEY]?: ClassType<unknown>[];
}

/**
 * @since 0.1.0
 */
export type JsonApiRelationshipsMap = Readonly<Record<string, ClassType<object>>>;

/**
 * @since 0.1.0
 */
export interface IJsonApiDtoOptions {
  /**
   * Override the entity's id property name (defaults to '@JsonApiResource.idPropertyName' or 'id').
   */
  idPropertyName?: string;
  /**
   * Whitelist of attribute keys to expose; defaults to all entity columns minus the id.
   */
  attributes?: string[];
  /**
   * Attribute keys to exclude from the generated DTO.
   */
  attributesExclude?: string[];
  /**
   * Whitelist of relationship keys.
   */
  relationships?: string[];
  /**
   * Relationship keys to exclude.
   */
  relationshipsExclude?: string[];
  /**
   * Relationship keys the write document **requires**. Omitting one answers 422 with the member in `source.pointer`
   * (`/data/relationships/<key>`) — and so does omitting the whole `relationships` object, which becomes required too:
   * without it there is nothing to check the members against. A required to-one relationship must also name a resource:
   * `{ data: null }` is refused at `…/<key>/data`. The schema documents each of them as required.
   *
   * Opt-in because requiredness cannot be inferred from the foreign key: a `NOT NULL` relation may still be omitted
   * when the server supplies it — from the path of a nested route, say. Who provides the value decides, and only the
   * caller knows that.
   *
   * Each key must be a relationship this document declares: a relation of the entity kept by `relationships` /
   * `relationshipsExclude` and writable on this operation per `@JsonApiResourceField`, or a key of `relationshipsMap`.
   * Naming any other throws when the document is built, instead of leaving a requirement nothing enforces. With
   * `relationshipsMap` the mapped class is the relationship's whole schema, so a required key only has to be present:
   * whether its `data` may be `null` is up to that class.
   */
  requiredRelationships?: string[];
  /**
   * Provide a fixed relationships map instead of deriving from TypeORM.
   */
  relationshipsMap?: JsonApiRelationshipsMap;
  /**
   * Override the prefix used for generated class names.
   */
  nameSeed?: string;
  /**
   * Extra OpenAPI models registered alongside the generated document.
   */
  extraModels?: ClassType<unknown>[];
}

/**
 * What a caller may declare as the type of a generated write document: `{ data: { type?, id?, … } }`.
 *
 * The document is built at runtime from the entity's metadata, which the type system cannot see, so its `attributes`
 * and `relationships` are only typed when the caller declares them, next to the factory call and `Pick`ed from the
 * entity. It types what a handler reads and changes nothing of what the document accepts.
 *
 * @since 0.3.0
 */
export interface IJsonApiWriteDocument {
  data: {
    type?: string;
    id?: string;
  };
}

/**
 * The write document a handler declares: `{ data: { type, id?, attributes?, relationships? } }`. Its instances are
 * typed as `TDocument` (see {@link IJsonApiWriteDocument}); by default, only `type` and `id` are.
 *
 * @since 0.1.0
 */
export type JsonApiWriteDto<TDocument extends IJsonApiWriteDocument = { data: JsonApiResourceObjectDto }> =
  ClassType<TDocument>;

/**
 * The resource object as it is **served** (`data`), plus the models to register with `@ApiExtraModels` so Swagger can
 * resolve every `$ref` it points at.
 *
 * @since 0.1.0
 */
export interface IJsonApiResourceObjectDto {
  DataDto: typeof JsonApiResourceObjectDto;
  ExtraModels: ClassType<unknown>[];
}

/**
 * Which document is being built — it decides the generated schema names.
 */
type JsonApiWriteOperation = 'create' | 'update';

/**
 * The three documents a resource generates. Beyond the schema names, this is what selects each document's attributes:
 * the served resource object carries what is readable, each write document what it accepts.
 */
type JsonApiDocumentKind = JsonApiWriteOperation | 'read';

/**
 * The permission each document consults on {@link IJsonApiFieldAccess} — the whole read/write split in one table.
 */
const DOCUMENT_ACCESS: Readonly<Record<JsonApiDocumentKind, keyof IJsonApiFieldAccess>> = {
  create: 'creatable',
  read: 'readable',
  update: 'updatable',
};

const writeRegistries: Readonly<Record<JsonApiWriteOperation, Map<ClassType<object>, JsonApiWriteDto>>> = {
  create: new Map<ClassType<object>, JsonApiWriteDto>(),
  update: new Map<ClassType<object>, JsonApiWriteDto>(),
};

const resourceObjectRegistry = new Map<ClassType<object>, IJsonApiResourceObjectDto>();

const identifierRegistry = new Map<ClassType<object>, typeof JsonApiResourceIdentifierDto>();

const relationshipRegistry = new Map<string, ClassType<unknown>>();

/**
 * Options given per call are specific to that document, so a cached one is only reused for the bare call.
 */
const hasOverrides = (options: IJsonApiDtoOptions): boolean =>
  Object.entries(options).some(([key, value]) => key !== 'nameSeed' && value !== undefined);

const getWriteDto = (
  operation: JsonApiWriteOperation,
  entity: ClassType<object>,
  options: IJsonApiDtoOptions
): JsonApiWriteDto => {
  const registry = writeRegistries[operation];

  const cached = registry.get(entity);

  if (cached && !hasOverrides(options)) {
    return cached;
  }

  const dto = buildWriteDto(operation, entity, options);

  if (!hasOverrides(options)) {
    registry.set(entity, dto);
  }

  return dto;
};

/**
 * The `POST` document for an entity — `{ data: { type, attributes?, relationships? } }`, derived from the entity's
 * TypeORM + class-validator metadata (see {@link IJsonApiDtoOptions} to narrow the write surface).
 *
 * A create and an update are **separate documents**: what a resource takes when it comes into existence is not what it
 * accepts afterwards (a profile is created for a user and never moves to another one). They were one shape for both
 * until it turned out that the shared schema names made Swagger document one operation with the other's body.
 *
 * Pass `TDocument` to type what a handler reads from the body (see {@link IJsonApiWriteDocument}).
 *
 * @since 0.1.0
 */
export const getJsonApiCreateDto = <TDocument extends IJsonApiWriteDocument = { data: JsonApiResourceObjectDto }>(
  entity: ClassType<object>,
  options: IJsonApiDtoOptions = {}
): JsonApiWriteDto<TDocument> => getWriteDto('create', entity, options) as JsonApiWriteDto<TDocument>;

/**
 * The `PATCH` document for an entity. Same derivation as {@link getJsonApiCreateDto}, and the place to leave out what an
 * update must not touch — a member absent from this document never reaches the service.
 *
 * Every attribute it declares may be omitted, even one the entity requires on create: JSON:API reads a missing
 * attribute as unchanged (see {@link omitMissingAttributesInUpdate}).
 *
 * @since 0.1.0
 */
export const getJsonApiUpdateDto = <TDocument extends IJsonApiWriteDocument = { data: JsonApiResourceObjectDto }>(
  entity: ClassType<object>,
  options: IJsonApiDtoOptions = {}
): JsonApiWriteDto<TDocument> => getWriteDto('update', entity, options) as JsonApiWriteDto<TDocument>;

/**
 * The served resource object (`data`) for OpenAPI **response** schemas — the whole entity, not a write whitelist, so it
 * is built from the entity alone and cached per entity.
 *
 * @since 0.1.0
 */
export const getJsonApiResourceObjectDto = (entity: ClassType<object>): IJsonApiResourceObjectDto => {
  const cached = resourceObjectRegistry.get(entity);

  if (cached) {
    return cached;
  }

  const dto = buildResourceObjectDto(entity);

  resourceObjectRegistry.set(entity, dto);

  return dto;
};

/**
 * @since 0.1.0
 */
export const getJsonApiResourceIdentifierDto = (entity: ClassType<object>): typeof JsonApiResourceIdentifierDto => {
  const cached = identifierRegistry.get(entity);

  if (cached) {
    return cached;
  }

  const dto = buildJsonApiResourceIdentifierDtoClass(entity);

  identifierRegistry.set(entity, dto);

  return dto;
};

/**
 * Builds the three nested schemas a document is made of. The `nameSeed` carries the operation (`ProfileUpdate…`), which
 * is what keeps the create and update variants of one entity from generating two different classes under the same name
 * — Swagger indexes schemas by class name, so a collision documents one operation with the other's body.
 *
 * `kind` is what makes the three documents genuinely differ in content rather than only in name: it selects which
 * attributes each one declares and what they demand — an update takes any subset of them (see
 * {@link buildAttributesDto}).
 */
const buildDocumentSchemas = (
  entity: ClassType<object>,
  options: IJsonApiDtoOptions,
  nameSeed: string,
  kind: JsonApiDocumentKind
): { DataDto: typeof JsonApiResourceObjectDto; extraModels: ClassType<unknown>[] } => {
  const AttributesDto = buildAttributesDto(entity, options, nameSeed, kind);

  const required = new Set(options.requiredRelationships);

  const {
    RelationshipsDto,
    extraModels: relationshipModels,
    declared,
  } = options.relationshipsMap
    ? buildRelationshipsDtoFromMap(options.relationshipsMap, nameSeed, required)
    : buildRelationshipsDto(entity, options, nameSeed, kind, required);

  assertRequiredRelationshipsDeclared(entity, kind, required, declared);

  if (kind !== 'read') {
    refuseReadOnlyFields(
      RelationshipsDto.prototype as object,
      getServedRelationshipKeys(entity).filter((key) => !declared.has(key))
    );
  }

  const DataDto = buildDataDto(entity, AttributesDto, RelationshipsDto, nameSeed, kind, required.size > 0);

  return {
    DataDto,
    extraModels: [AttributesDto, RelationshipsDto, DataDto, ...relationshipModels, ...(options.extraModels ?? [])],
  };
};

const buildWriteDto = (
  operation: JsonApiWriteOperation,
  entity: ClassType<object>,
  options: IJsonApiDtoOptions
): JsonApiWriteDto => {
  const nameSeed = options.nameSeed ?? `${entity.name}${operation === 'create' ? 'Create' : 'Update'}`;

  const { DataDto, extraModels } = buildDocumentSchemas(entity, options, nameSeed, operation);

  class WriteDto {
    @Nested(DataDto as unknown as ClassType<Record<string, unknown>>, { required: true })
    data!: InstanceType<typeof DataDto>;
  }

  (WriteDto as IOpenApiFactoryHost)[OPENAPI_METADATA_FACTORY] = (): Record<string, IOpenApiPropertyMetadata> => ({
    data: { required: true, type: (): unknown => DataDto },
  });

  allowJsonApiMembers(WriteDto.prototype, DOCUMENT_MEMBERS);

  markJsonApiObject(WriteDto, { data: DataDto });

  setClassName(WriteDto, `${nameSeed}Dto`);

  (WriteDto as IExtraModelsHost)[JSON_API_EXTRA_MODELS_KEY] = [...extraModels, WriteDto];

  return WriteDto;
};

const buildResourceObjectDto = (entity: ClassType<object>): IJsonApiResourceObjectDto => {
  const { DataDto, extraModels } = buildDocumentSchemas(entity, {}, entity.name, 'read');

  return { DataDto, ExtraModels: extraModels };
};

/**
 * The condition `@IsOptional()` should carry on a column that cannot hold `null`: the attribute may be omitted, but
 * sending it as `null` is validated (and rejected) instead of skipped.
 */
const isDefinedCondition = (_object: unknown, value: unknown): boolean => value !== undefined;

/**
 * Declares a nested member that may be omitted but never sent as `null` — `attributes`, `relationships`, and each
 * relationship of the document.
 *
 * `Nested` with `required: false` would apply `@IsOptional()`, which skips `null` as well as `undefined`, so a member
 * explicitly set to `null` validated clean and was then stripped by `whitelist` — accepted in silence instead of
 * refused (the same trap {@link rejectNullOnNonNullableColumns} closes for columns). With `@ValidateIf(!== undefined)`
 * omitting still skips validation, while `null` reaches `Nested`'s own `IsObject` and answers 422.
 *
 * `@ApiProperty` is applied here rather than left to `Nested`, because the schema must still document the member as
 * optional: what changed is the meaning of sending it, not whether it has to be sent. `documentation` is what the field
 * declares about itself — a relationship's `description`, say.
 */
const nestedOmittableNeverNull = (
  TargetClass: ClassType<Record<string, unknown>>,
  prototype: object,
  propertyName: string,
  documentation: IJsonApiFieldDocumentation = {}
): void => {
  ValidateIf(isDefinedCondition)(prototype, propertyName);

  Nested(TargetClass)(prototype, propertyName);

  ApiProperty({ required: false, type: (): unknown => TargetClass, ...documentation })(prototype, propertyName);
};

/**
 * The required counterpart of {@link nestedOmittableNeverNull}: `@IsDefined()` where that one has the `@ValidateIf`, so
 * omitting the member fails validation, and `required` in the schema. `@IsDefined()` refuses `null` as well — a member
 * the document requires can be neither left out nor sent empty.
 */
const nestedRequired = (
  TargetClass: ClassType<Record<string, unknown>>,
  prototype: object,
  propertyName: string,
  documentation: IJsonApiFieldDocumentation = {}
): void => {
  Nested(TargetClass, { required: true, ...documentation })(prototype, propertyName);
};

/**
 * Declares a nested member that accepts nothing, so each thing a client puts in it gets its own answer: `403` for a
 * field the resource serves, `422` for one it does not have. The schema leaves the member out.
 */
const nestedUndocumented = (
  TargetClass: ClassType<Record<string, unknown>>,
  prototype: object,
  propertyName: string
): void => {
  ValidateIf(isDefinedCondition)(prototype, propertyName);

  IsObject()(prototype, propertyName);

  ValidateNested()(prototype, propertyName);

  TransformType(() => TargetClass)(prototype, propertyName);
};

/**
 * Fails the build of a document whose `requiredRelationships` names a relationship it does not declare. Such a key
 * would otherwise be dropped in silence, and the requirement with it — while still making the `relationships` object
 * mandatory, for a member that is not there.
 */
const assertRequiredRelationshipsDeclared = (
  entity: ClassType<object>,
  kind: JsonApiDocumentKind,
  required: ReadonlySet<string>,
  declared: ReadonlySet<string>
): void => {
  const undeclared = [...required].filter((key) => !declared.has(key));

  if (undeclared.length === 0) {
    return;
  }

  throw new Error(
    `The ${kind} document of ${entity.name} requires ${undeclared.map((key) => `"${key}"`).join(', ')}, which it ` +
      'does not declare. A required relationship must be a relation of the entity kept by `relationships` / ' +
      '`relationshipsExclude` and writable on this operation per `@JsonApiResourceField`, or a key of ' +
      '`relationshipsMap`.'
  );
};

/**
 * Hardens the optional attributes whose column is `NOT NULL`.
 *
 * [`@IsOptional()` skips **every** validator when the value is `null` **or**
 * `undefined`](https://github.com/typestack/class-validator#conditional-validation), and that is how an entity declares
 * "this attribute may be omitted on create" (an update takes any subset of the attributes anyway, see
 * {@link omitMissingAttributesInUpdate}). The unintended half is that an explicit `null` then crosses the whole pipe
 * untouched and dies against the database constraint: the client gets a `500` where a `422` was owed.
 *
 * The fix lives here, in the DTO factory, and not in each entity, because this is the single place every write DTO
 * passes through: whoever declares a new column cannot forget a rule they never had to know about. The condition is
 * replaced on the copy `PickType` left in the DTO — `inheritValidationMetadata` clones each metadata entry — so the
 * entity's own validation stays exactly as declared. The replacement **assigns** a fresh array rather than mutating the
 * existing one, because that clone is shallow and the array instance is still shared with the entity.
 *
 * Only real columns are affected: a computed attribute has no constraint to violate, and a `nullable` column accepts
 * `null` legitimately — and only the **write** documents, since it narrows a validation condition and nothing validates
 * a response.
 */
const rejectNullOnNonNullableColumns = (
  entity: ClassType<object>,
  dto: ClassType<Record<string, unknown>>,
  attributes: string[]
): void => {
  const nonNullable = new Set(
    attributes.filter((attribute) => {
      const column = findEntityColumnMetadata(entity, attribute);

      return column !== undefined && column.mode === 'regular' && column.options.nullable !== true;
    })
  );

  if (nonNullable.size === 0) {
    return;
  }

  for (const metadata of getMetadataStorage().getTargetValidationMetadatas(dto, '', false, false)) {
    if (metadata.type === ValidationTypes.CONDITIONAL_VALIDATION && nonNullable.has(metadata.propertyName)) {
      metadata.constraints = [isDefinedCondition];
    }
  }
};

/**
 * Makes every attribute of an update document omittable. [JSON:API
 * 1.1](https://jsonapi.org/format/1.1/#crud-updating-resource-attributes) reads an attribute missing from a `PATCH` as
 * if it were sent with its current value, and `CrudServiceBase.update` already applies it that way (it skips
 * `undefined`). Without this, the update document inherited the entity's validators untouched, so a `PATCH` had to
 * carry every attribute the entity requires on create.
 *
 * It **adds** a condition instead of replacing the ones there, unlike {@link rejectNullOnNonNullableColumns}:
 * class-validator ANDs conditionals, so `value !== undefined` only adds "skip it when missing". An attribute that is
 * sent is validated as on create, and `null` on a `NOT NULL` column is still a `422`, from the attribute's own
 * validators or from that hardening.
 */
const omitMissingAttributesInUpdate = (dto: ClassType<Record<string, unknown>>, attributes: string[]): void => {
  for (const attribute of attributes) {
    ValidateIf(isDefinedCondition)(dto.prototype as object, attribute);
  }
};

// ---------------------------------------------------------------------------
// AttributesDto
// ---------------------------------------------------------------------------

/**
 * The effective access of one **attribute**: what `resolveJsonApiFieldAccess` resolves, narrowed by the single rule
 * that only makes sense once the candidate list is known to hold attributes and nothing else — an attribute with no
 * column behind it has nothing to write to, so it is served but never accepted.
 *
 * The resolver deliberately leaves that case alone: it is handed a bare property name, and on an entity a property
 * without column metadata is just as likely to be a _relation_, which is perfectly writable through the relationships
 * object. Applying the rule there would make every relation non-writable.
 *
 * `isEntity` guards it for the same reason in the other direction: on a plain (non-entity) resource class no property
 * has a column at all, the decorator is the only source of access, and the rule would empty every write document.
 */
const resolveAttributeAccess = (
  entity: ClassType<object>,
  attribute: string,
  isEntity: boolean
): IJsonApiFieldAccess => {
  const access = resolveJsonApiFieldAccess(entity, attribute);

  if (isEntity && findEntityColumnMetadata(entity, attribute) === undefined) {
    return { ...access, creatable: false, updatable: false };
  }

  return access;
};

/**
 * OpenAPI's access flags, **derived** from the resolved access rather than declared: on the served resource object an
 * attribute no write document accepts is `readOnly`, and on a write document an attribute that is never served is
 * `writeOnly`. Neither is ever written by a consumer — `@JsonApiResourceField` only ever states restrictions.
 */
const documentedAccessFlags = (
  kind: JsonApiDocumentKind,
  access: IJsonApiFieldAccess
): { readOnly?: boolean; writeOnly?: boolean } => {
  if (kind === 'read') {
    return access.creatable || access.updatable ? {} : { readOnly: true };
  }

  return access.readable ? {} : { writeOnly: true };
};

const buildAttributesDto = (
  entity: ClassType<object>,
  options: IJsonApiDtoOptions,
  nameSeed: string,
  kind: JsonApiDocumentKind
): ClassType<Record<string, unknown>> => {
  const metadata = entityResourceMetadata(entity);

  const idPropertyName = options.idPropertyName ?? metadata?.idPropertyName ?? 'id';

  const defaultExclude = new Set([idPropertyName]);

  // Presence, not length: an empty whitelist is a resource saying "none of
  // them", which is a real answer — `[]` used to read as "no whitelist" and
  // quietly exposed everything.
  const explicit = options.attributes ? new Set(options.attributes) : null;

  const excluded = new Set(options.attributesExclude);

  const notAttributes = new Set([
    ...defaultExclude,
    // `@RelationId` FK mirror columns (e.g. `userId`, `coachId`) are surfaced as
    // relationship linkage, never as attributes — exclude them from the DTO the
    // same way the interceptor hides them from the serialized `attributes` and
    // the query-params helper drops them from the sparse-fieldset enum.
    ...getRelationIdMirrorMap(entity).values(),
  ]);

  const columns = getEntityColumnKeys(entity);

  const validationKeys = getEntityValidationKeys(entity);

  const candidates = [...new Set([...columns, ...validationKeys])];

  const isEntity = isTypeOrmEntityClass(entity);

  // The whole point of building one AttributesDto per document: a candidate that
  // survives the whitelists is still only declared where its access allows it —
  // readable on the served resource object, creatable on `POST`, updatable on
  // `PATCH`. The ones left out are refused, so this is the read/write split
  // becoming an answer.
  const resolved = candidates
    .filter((candidate) => !notAttributes.has(candidate))
    .map((candidate): [string, IJsonApiFieldAccess] => [
      candidate,
      resolveAttributeAccess(entity, candidate, isEntity),
    ]);

  const declared = resolved
    .filter(([candidate]) => (explicit ? explicit.has(candidate) : true))
    .filter(([candidate]) => !excluded.has(candidate))
    .filter(([, access]) => access[DOCUMENT_ACCESS[kind]]);

  const attributes = declared.map(([attribute]) => attribute);

  // Served, and not accepted here. One that is not served stays undeclared, and
  // gets the answer of an attribute that does not exist.
  const relationKeys = new Set(getEntityRelationsMetadata(entity).map((relation) => relation.propertyName));

  const readOnly =
    kind === 'read'
      ? []
      : resolved
          .filter(([candidate, access]) => access.readable && !attributes.includes(candidate))
          .map(([candidate]) => candidate)
          .filter((candidate) => !relationKeys.has(candidate));

  if (attributes.length === 0) {
    class EmptyAttributesDto {}

    refuseReadOnlyFields(EmptyAttributesDto.prototype, readOnly);

    markJsonApiFields(EmptyAttributesDto);

    (EmptyAttributesDto as unknown as Record<string, unknown>)[JSON_API_EMPTY_DTO] = true;

    setClassName(EmptyAttributesDto, `${nameSeed}AttributesDto`);

    return EmptyAttributesDto as unknown as ClassType<Record<string, unknown>>;
  }

  // PickType from @nestjs/mapped-types expects `Type<T>` (`new (...args: any[])`)
  // and a strict tuple of property keys. Our ClassType uses
  // `new (...args: never[])` and `attributes` is `string[]` derived at
  // runtime, so we bridge both at this single boundary.
  const PickedDto = PickType(
    entity as unknown as Type<Record<string, unknown>>,
    attributes as unknown as readonly never[]
  );

  if (kind !== 'read') {
    rejectNullOnNonNullableColumns(entity, PickedDto, attributes);
  }

  if (kind === 'update') {
    omitMissingAttributesInUpdate(PickedDto, attributes);
  }

  refuseReadOnlyFields(PickedDto.prototype as object, readOnly);

  markJsonApiFields(PickedDto);

  const attributesMetadata: Record<string, IOpenApiPropertyMetadata> = {};

  for (const [attribute, access] of declared) {
    const columnArgs = findEntityColumnMetadata(entity, attribute);

    const designType = resolveDesignType(entity.prototype as object, attribute);

    const { type: swaggerType, format } = resolveSwaggerTypeInfo(
      columnArgs?.mode,
      columnArgs?.options?.type,
      designType
    );

    const accessFlags = documentedAccessFlags(kind, access);

    Allow()(PickedDto.prototype as object, attribute);

    ApiProperty({
      required: false,
      type: (): unknown => swaggerType,
      ...(format ? { format } : {}),
      ...getDeclaredFieldDocumentation(entity, attribute, 'attribute'),
      ...accessFlags,
    })(PickedDto.prototype as object, attribute);

    attributesMetadata[attribute] = {
      required: false,
      type: (): unknown => swaggerType,
      ...accessFlags,
    };
  }

  (PickedDto as IOpenApiFactoryHost)[OPENAPI_METADATA_FACTORY] = documentedMetadataFactory(
    entity,
    attributesMetadata,
    'attribute'
  );

  setClassName(PickedDto, `${nameSeed}AttributesDto`);

  return PickedDto;
};

// ---------------------------------------------------------------------------
// RelationshipsDto
// ---------------------------------------------------------------------------

/**
 * What a relationships builder hands back: the schema, the models it references, and the keys it declared — the set
 * `requiredRelationships` is checked against.
 */
interface IRelationshipsDtoBuild {
  RelationshipsDto: ClassType<Record<string, unknown>>;
  extraModels: ClassType<unknown>[];
  declared: ReadonlySet<string>;
}

/**
 * The relationships half of one document. Like {@link buildAttributesDto} it consults `kind`: a relation is declared
 * only where its access allows it — readable on the served resource object, creatable on `POST`, updatable on `PATCH`.
 *
 * `buildRelationshipsDtoFromMap` has no equivalent check on purpose: it is handed an explicit map of relationship
 * targets with no owning entity to resolve access against, so the map itself is the declaration.
 */
const buildRelationshipsDto = (
  entity: ClassType<object>,
  options: IJsonApiDtoOptions,
  nameSeed: string,
  kind: JsonApiDocumentKind,
  required: ReadonlySet<string>
): IRelationshipsDtoBuild => {
  class RelationshipsDto {}

  // Presence, not length — same reading as the attributes whitelist above.
  const explicit = options.relationships ? new Set(options.relationships) : null;

  const excluded = options.relationshipsExclude ? new Set(options.relationshipsExclude) : new Set<string>();

  const extraModels: ClassType<unknown>[] = [];

  const relationshipMetadata: Record<string, IOpenApiPropertyMetadata> = {};

  const relationshipDtos: Record<string, ClassType<object>> = {};

  const relations = getEntityRelationsMetadata(entity);

  for (const relation of relations) {
    // Read before any relation is skipped, so a misplaced example fails every
    // document of the entity rather than only those that declare the relation.
    const documentation = getDeclaredFieldDocumentation(entity, relation.propertyName, 'relationship');

    if (explicit && !explicit.has(relation.propertyName)) {
      continue;
    }

    if (excluded.has(relation.propertyName)) {
      continue;
    }

    if (!resolveJsonApiFieldAccess(entity, relation.propertyName)[DOCUMENT_ACCESS[kind]]) {
      continue;
    }

    const target = resolveRelationTarget(relation);

    if (!target) {
      continue;
    }

    let identifierDto: typeof JsonApiResourceIdentifierDto;

    try {
      identifierDto = getJsonApiResourceIdentifierDto(target);
    } catch {
      continue;
    }

    extraModels.push(identifierDto);

    const isToMany = relation.relationType === 'one-to-many' || relation.relationType === 'many-to-many';

    const isRequired = required.has(relation.propertyName);

    const relationshipDto = getRelationshipDto(target, identifierDto, isToMany, isRequired);

    extraModels.push(relationshipDto);

    (isRequired ? nestedRequired : nestedOmittableNeverNull)(
      relationshipDto as unknown as ClassType<Record<string, unknown>>,
      RelationshipsDto.prototype,
      relation.propertyName,
      documentation
    );

    relationshipDtos[relation.propertyName] = relationshipDto as ClassType<object>;

    relationshipMetadata[relation.propertyName] = {
      required: isRequired,
      type: (): unknown => relationshipDto,
    };
  }

  (RelationshipsDto as IOpenApiFactoryHost)[OPENAPI_METADATA_FACTORY] = documentedMetadataFactory(
    entity,
    relationshipMetadata,
    'relationship'
  );

  if (Object.keys(relationshipMetadata).length === 0) {
    (RelationshipsDto as unknown as Record<string, unknown>)[JSON_API_EMPTY_DTO] = true;
  }

  markJsonApiFields(RelationshipsDto, relationshipDtos);

  setClassName(RelationshipsDto, `${nameSeed}RelationshipsDto`);

  return {
    RelationshipsDto: RelationshipsDto as unknown as ClassType<Record<string, unknown>>,
    extraModels,
    declared: new Set(Object.keys(relationshipMetadata)),
  };
};

/**
 * The relationships a response of the resource carries: the readable ones whose target is a resource too.
 */
const getServedRelationshipKeys = (entity: ClassType<object>): string[] =>
  getEntityRelationsMetadata(entity)
    .filter((relation) => {
      const target = resolveRelationTarget(relation);

      return (
        target !== undefined &&
        getJsonApiResourceMetadata(target) !== undefined &&
        resolveJsonApiFieldAccess(entity, relation.propertyName).readable
      );
    })
    .map((relation) => relation.propertyName);

const buildRelationshipsDtoFromMap = (
  relationshipsMap: JsonApiRelationshipsMap,
  nameSeed: string,
  required: ReadonlySet<string>
): IRelationshipsDtoBuild => {
  class RelationshipsDto {}

  const extraModels: ClassType<unknown>[] = [];

  const relationshipMetadata: Record<string, IOpenApiPropertyMetadata> = {};

  const relationshipDtos: Record<string, ClassType<object>> = {};

  for (const [relationKey, relationshipDto] of Object.entries(relationshipsMap)) {
    extraModels.push(relationshipDto);

    const isRequired = required.has(relationKey);

    (isRequired ? nestedRequired : nestedOmittableNeverNull)(
      relationshipDto as ClassType<Record<string, unknown>>,
      RelationshipsDto.prototype,
      relationKey
    );

    relationshipDtos[relationKey] = relationshipDto;

    relationshipMetadata[relationKey] = {
      required: isRequired,
      type: (): unknown => relationshipDto,
    };
  }

  (RelationshipsDto as IOpenApiFactoryHost)[OPENAPI_METADATA_FACTORY] = (): Record<string, IOpenApiPropertyMetadata> =>
    relationshipMetadata;

  if (Object.keys(relationshipMetadata).length === 0) {
    (RelationshipsDto as unknown as Record<string, unknown>)[JSON_API_EMPTY_DTO] = true;
  }

  markJsonApiFields(RelationshipsDto, relationshipDtos);

  setClassName(RelationshipsDto, `${nameSeed}RelationshipsDto`);

  return {
    RelationshipsDto: RelationshipsDto as unknown as ClassType<Record<string, unknown>>,
    extraModels,
    declared: new Set(Object.keys(relationshipMetadata)),
  };
};

/**
 * The relationship schema for one relation target, cached per target and shape. A **required** to-one relationship has
 * a shape of its own, whose linkage cannot be `null`; a to-many one keeps the common shape, since an empty array is
 * still a value the client chose to send.
 */
const getRelationshipDto = (
  entity: ClassType<object>,
  identifierDto: typeof JsonApiResourceIdentifierDto,
  isToMany: boolean,
  isRequired: boolean
): ClassType<unknown> => {
  const shape = isToMany ? 'toMany' : isRequired ? 'toOneRequired' : 'toOne';

  const key = `${entity.name}:${shape}`;

  const cached = relationshipRegistry.get(key);

  if (cached) {
    return cached;
  }

  const dto = isToMany
    ? buildToManyRelationshipDtoClass(identifierDto)
    : buildToOneRelationshipDtoClass(identifierDto, { nullable: !isRequired });

  relationshipRegistry.set(key, dto);

  return dto;
};

// ---------------------------------------------------------------------------
// DataDto
// ---------------------------------------------------------------------------

const buildDataDto = (
  entity: ClassType<object>,
  AttributesDto: ClassType<Record<string, unknown>>,
  RelationshipsDto: ClassType<Record<string, unknown>>,
  nameSeed: string,
  kind: JsonApiDocumentKind,
  relationshipsRequired: boolean
): typeof JsonApiResourceObjectDto => {
  // The server assigns the id of a resource it creates, and a served one always carries it.
  const ResourceObjectDto = buildJsonApiResourceObjectDtoClass(entity, {
    id: kind === 'create' ? 'forbidden' : 'required',
  });

  class DataDto extends ResourceObjectDto {
    declare attributes?: InstanceType<typeof AttributesDto>;

    declare relationships?: InstanceType<typeof RelationshipsDto>;
  }

  const hasAttributes = !isEmptyDto(AttributesDto);

  const hasRelationships = !isEmptyDto(RelationshipsDto);

  // Describe the nested DTOs to Swagger with the lazy `type: () => <Dto>`
  // resolver. `SwaggerModule.createDocument` requires a resolvable type per
  // property; an `allOf: [{ $ref }]` without a `type` makes the schema-object
  // factory throw a (misleadingly named) "circular dependency" error.
  if (hasAttributes) {
    nestedOmittableNeverNull(AttributesDto, DataDto.prototype, 'attributes');
  } else {
    nestedUndocumented(AttributesDto, DataDto.prototype, 'attributes');
  }

  // A required member makes its container required too: a document without
  // `relationships` never reaches the validation of the members inside it, so
  // the omission would pass unnoticed.
  if (hasRelationships) {
    (relationshipsRequired ? nestedRequired : nestedOmittableNeverNull)(
      RelationshipsDto,
      DataDto.prototype,
      'relationships'
    );
  } else {
    nestedUndocumented(RelationshipsDto, DataDto.prototype, 'relationships');
  }

  allowJsonApiMembers(DataDto.prototype, RESOURCE_OBJECT_MEMBERS);

  markJsonApiObject(DataDto, { attributes: AttributesDto, relationships: RelationshipsDto });

  setClassName(DataDto, `${nameSeed}DataDto`);

  return DataDto;
};

// ---------------------------------------------------------------------------
// class-validator and relation-target metadata helpers
// (column / relation / hierarchy lookups come from the entity introspection helpers).
// ---------------------------------------------------------------------------

const getEntityValidationKeys = (entity: ClassType<object>): string[] => {
  const metadatas = getMetadataStorage().getTargetValidationMetadatas(entity, '', false, false);

  const keys = metadatas.map((metadata) => metadata.propertyName).filter((key) => key !== undefined);

  return [...new Set(keys)];
};

const resolveRelationTarget = (relation: RelationMetadataArgs): ClassType<object> | undefined => {
  const target = relation.type;

  if (typeof target === 'string') {
    const table = getMetadataArgsStorage().tables.find(
      (entry) => (typeof entry.target === 'function' && entry.target.name === target) || entry.name === target
    );

    if (table && typeof table.target === 'function') {
      return table.target as ClassType<object>;
    }

    return undefined;
  }

  if (typeof target === 'function') {
    try {
      const resolved = (target as () => unknown)();

      if (typeof resolved === 'function') {
        return resolved as ClassType<object>;
      }
    } catch {
      // Fallthrough: relation target is the function constructor itself.
    }

    return target as ClassType<object>;
  }

  return undefined;
};

// ---------------------------------------------------------------------------
// Swagger type inference helpers.
// ---------------------------------------------------------------------------

const isColumnType = (columnType: unknown, candidates: readonly string[]): boolean => {
  if (typeof columnType !== 'string') {
    return false;
  }

  return candidates.includes(columnType.toLowerCase());
};

/**
 * The ORM-managed timestamp columns — they carry a date-time value regardless of the declared column type. Purely a
 * _typing_ question, which is why it stays here: whether such a column is writable is a different one, answered once
 * for the whole package by `resolveJsonApiFieldAccess` (`#/utils/`).
 */
const isManagedDateColumnMode = (mode?: string): boolean =>
  mode === 'createDate' || mode === 'updateDate' || mode === 'deleteDate';

const resolveSwaggerTypeInfo = (mode?: string, columnType?: unknown, designType?: unknown): ISwaggerTypeInfo => {
  if (isManagedDateColumnMode(mode)) {
    return { type: String, format: 'date-time' };
  }

  if (isColumnType(columnType, ['date'])) {
    return { type: String, format: 'date' };
  }

  if (isColumnType(columnType, ['timestamp', 'timestamptz', 'datetime', 'timestamp with time zone'])) {
    return { type: String, format: 'date-time' };
  }

  if (isColumnType(columnType, ['uuid', 'varchar', 'character varying', 'text', 'citext', 'char'])) {
    return { type: String };
  }

  if (isColumnType(columnType, ['int', 'int4', 'int8', 'integer', 'bigint', 'smallint', 'decimal', 'numeric'])) {
    return { type: Number };
  }

  if (isColumnType(columnType, ['float', 'double precision', 'real'])) {
    return { type: Number };
  }

  if (isColumnType(columnType, ['boolean', 'bool'])) {
    return { type: Boolean };
  }

  if (isColumnType(columnType, ['json', 'jsonb', 'simple-json'])) {
    return { type: Object as ClassType<unknown> };
  }

  if (typeof columnType === 'function' && (columnType as unknown) === Date) {
    return { type: String, format: 'date-time' };
  }

  if (designType === Date) {
    return { type: String, format: 'date-time' };
  }

  if (designType === Number) {
    return { type: Number };
  }

  if (designType === Boolean) {
    return { type: Boolean };
  }

  if (designType === String) {
    return { type: String };
  }

  if (typeof designType === 'function') {
    return { type: designType as ClassType<unknown> };
  }

  return { type: String };
};

const resolveDesignType = (target: object, propertyKey: string): unknown => {
  let current: object | null = target;

  while (current) {
    const designType = Reflect.getMetadata('design:type', current, propertyKey) as unknown;

    if (typeof designType === 'function') {
      return designType;
    }

    current = Object.getPrototypeOf(current) as object | null;
  }

  return undefined;
};

const entityResourceMetadata = (entity: ClassType<object>): { idPropertyName?: string } | undefined => {
  const metadata = Reflect.getMetadata('JsonApiResourceMetadata', entity) as { idPropertyName?: string } | undefined;

  return metadata;
};

const isEmptyDto = (dto: ClassType<unknown>): boolean =>
  Boolean((dto as unknown as Record<string, unknown>)[JSON_API_EMPTY_DTO]);

const setClassName = (target: object, name: string): void => {
  Object.defineProperty(target, 'name', { value: name });
};

/**
 * Drops the cached DTOs of an entity across every registry (create, update, resource object and identifier). Useful in
 * tests that re-instantiate the same class.
 *
 * @since 0.1.0
 */
export const clearJsonApiDtoCache = (entity?: ClassType<object>): void => {
  if (entity) {
    writeRegistries.create.delete(entity);

    writeRegistries.update.delete(entity);

    resourceObjectRegistry.delete(entity);

    identifierRegistry.delete(entity);

    return;
  }

  writeRegistries.create.clear();

  writeRegistries.update.clear();

  resourceObjectRegistry.clear();

  identifierRegistry.clear();

  relationshipRegistry.clear();
};
