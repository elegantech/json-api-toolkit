import { HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiProperty, type ApiPropertyOptions } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import {
  Allow,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';

import type { IJsonApiErrorContext } from '#/utils/json-api-errors-mapper.js';
import type { ClassType, JsonApiResourceMetadata, ResourceClass } from '@elegantech/json-api-core';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';
import { JSON_API_ERROR_CODES } from '#/errors/json-api-error-codes.js';
import { Nested, NestedArray } from '#/utils/class-validator-decorators.js';
import { markJsonApiObject } from '#/utils/json-api-members.js';
import { INTEGER_ID_PATTERN, type ResourceIdFormat, resolveResourceIdFormat } from '#/utils/resource-id-format.js';

const reflector = new Reflector();

type AnyConstructor = new (...args: never[]) => unknown;

/**
 * A DTO class bound to a resource: an identifier or a resource object.
 */
interface IResourceBoundConstructor {
  readonly resourceEntity?: ResourceClass;
  readonly resourceMetadata?: JsonApiResourceMetadata;
}

type ResourceBoundConstructorWithMetadata = AnyConstructor & IResourceBoundConstructor;

const isResourceBoundConstructor = (value: unknown): value is ResourceBoundConstructorWithMetadata =>
  typeof value === 'function' && ('resourceEntity' in value || 'resourceMetadata' in value);

const getResourceMetadata = (object: object): JsonApiResourceMetadata | undefined => {
  const constructor = object.constructor;

  if (!isResourceBoundConstructor(constructor)) {
    return undefined;
  }

  return constructor.resourceMetadata;
};

/**
 * The `@JsonApiResource` metadata of the entity a DTO class is bound to, for its static `resourceMetadata`.
 */
const getBoundResourceMetadata = (resourceEntity: ResourceClass | undefined): JsonApiResourceMetadata | undefined => {
  if (!resourceEntity) {
    return undefined;
  }

  const metadata = reflector.get(JsonApiResource, resourceEntity);

  if (!metadata) {
    throw new Error(`Resource metadata not found. Missing @JsonApiResource() decorator on ${resourceEntity.name}?`);
  }

  return metadata;
};

/**
 * A `type` other than the resource's. Only a non-empty string is compared: a missing, empty or malformed `type` is left
 * to the validators that require one, so it is not also reported as the wrong type.
 *
 * @since 0.1.0
 */
@ValidatorConstraint({ name: 'MatchesResourceType', async: false })
export class MatchesResourceTypeConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const metadata = getResourceMetadata(args.object);

    if (!metadata || typeof value !== 'string' || value === '') {
      return true;
    }

    return metadata.resourceType === value;
  }

  defaultMessage(args: ValidationArguments): string {
    const metadata = getResourceMetadata(args.object);

    return metadata ? `Type must be '${metadata.resourceType}'.` : 'Type does not match the resource.';
  }
}

/**
 * Any `id` in a document that creates a resource: the server assigns them.
 */
@ValidatorConstraint({ name: JSON_API_ERROR_CODES.CLIENT_GENERATED_ID, async: false })
class ClientGeneratedIdConstraint implements ValidatorConstraintInterface {
  validate(): boolean {
    return false;
  }

  defaultMessage(): string {
    return 'Ids are assigned by the server: leave id out of a document that creates a resource.';
  }
}

/**
 * A `lid` in an identifier with no `id`. It names a resource created by the same request, and JSON:API leaves optional
 * to resolve it.
 */
@ValidatorConstraint({ name: JSON_API_ERROR_CODES.UNSUPPORTED_LOCAL_ID, async: false })
class NamesResourceByIdConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, { object }: ValidationArguments): boolean {
    return (object as { id?: unknown }).id !== undefined;
  }

  defaultMessage(): string {
    return 'A resource cannot be linked by its lid: name it by its id.';
  }
}

/**
 * Any value of a field the resource serves and a write document does not accept.
 */
@ValidatorConstraint({ name: JSON_API_ERROR_CODES.READ_ONLY_FIELD, async: false })
class ReadOnlyFieldConstraint implements ValidatorConstraintInterface {
  validate(): boolean {
    return false;
  }

  defaultMessage({ property }: ValidationArguments): string {
    return `Clients cannot set ${property} here: leave it out of the document.`;
  }
}

/**
 * @since 0.1.0
 */
@ValidatorConstraint({ name: 'IdXorAttributes', async: false })
export class IdXorAttributesConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const target: unknown = args.object;

    if (typeof target !== 'object' || target === null) {
      return false;
    }

    const id = 'id' in target ? target.id : undefined;

    const attributes = 'attributes' in target ? target.attributes : undefined;

    const hasId = typeof id === 'string' && id.length > 0;

    const hasAttributes =
      attributes !== null &&
      attributes !== undefined &&
      typeof attributes === 'object' &&
      Object.keys(attributes).length > 0;

    return (hasId && !hasAttributes) || (!hasId && hasAttributes);
  }

  defaultMessage(): string {
    return 'Provide either "id" or "attributes" (but not both).';
  }
}

/**
 * What a relationship object may carry beside `data`.
 *
 * @since 0.1.0
 */
export const RELATIONSHIP_MEMBERS: readonly string[] = ['meta', 'links'];

/**
 * What a resource object may carry beside `attributes` / `relationships`.
 *
 * @since 0.1.0
 */
export const RESOURCE_OBJECT_MEMBERS: readonly string[] = ['meta', 'links', 'lid'];

/**
 * What a **write** document may carry beside `data`.
 *
 * `included` has no use in a request: the resources it holds are not written.
 *
 * @since 0.1.0
 */
export const DOCUMENT_MEMBERS: readonly string[] = ['meta', 'links', 'jsonapi', 'included'];

/**
 * Declares members JSON:API allows on a kind of object but this layer neither reads nor validates. Declaring them is
 * what lets a client round-trip a document it just read: validation drops them before the handler runs, instead of
 * refusing the request over a member the spec permits.
 *
 * @since 0.1.0
 */
export const allowJsonApiMembers = (prototype: object, members: readonly string[]): void => {
  for (const member of members) {
    Allow()(prototype, member);
  }
};

/**
 * Abstract resource identifier object (JSON:API). Subclasses produced by the factory
 * `buildJsonApiResourceIdentifierDtoClass` bind a concrete entity to `resourceEntity` so the `type` field gets a
 * default and is validated.
 *
 * @since 0.1.0
 */
export abstract class JsonApiResourceIdentifierDto<TType extends string = string> {
  @IsString()
  @IsNotEmpty()
  @IsOptional()
  @ApiProperty({ required: false, type: 'string' })
  id?: string;

  @Validate(MatchesResourceTypeConstraint)
  @Transform(({ obj, value }: TransformFnParams): string | undefined => {
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }

    const target: unknown = obj;

    if (typeof target === 'object' && target !== null) {
      const constructor = target.constructor;

      if (isResourceBoundConstructor(constructor)) {
        return constructor.resourceMetadata?.resourceType;
      }
    }

    return typeof value === 'string' ? value : undefined;
  })
  @IsOptional()
  @ApiProperty({ required: false, type: 'string' })
  type!: TType | NonNullable<string>;

  static resourceEntity?: ResourceClass;

  static get resourceMetadata(): JsonApiResourceMetadata | undefined {
    return getBoundResourceMetadata(this.resourceEntity);
  }
}

/**
 * How a resource object reports a `type` the endpoint does not serve: as a conflict, which the validation pipe answers
 * with `409` and that error alone.
 */
const TYPE_CONFLICT: IJsonApiErrorContext = { status: HttpStatus.CONFLICT, title: 'Conflict' };

/**
 * How a write document reports what the server does not let a client set. The validation pipe answers `403` when a
 * request gets nothing else wrong.
 */
const FORBIDDEN: IJsonApiErrorContext = { status: HttpStatus.FORBIDDEN, title: 'Forbidden' };

/**
 * Declares members of a write document only to refuse them with `403`, `null` included. Without a declaration the pipe
 * would answer the `422` of a member that does not exist. The schema leaves them out: no request may carry them.
 *
 * @since 0.6.0
 */
export const refuseReadOnlyFields = (prototype: object, fields: readonly string[]): void => {
  for (const field of fields) {
    ValidateIf((_object: unknown, value: unknown) => value !== undefined)(prototype, field);

    Validate(ReadOnlyFieldConstraint, { context: FORBIDDEN })(prototype, field);
  }
};

/**
 * Abstract resource object (JSON:API): the primary data of a document. Subclasses produced by
 * `buildJsonApiResourceObjectDtoClass` bind a concrete entity to `resourceEntity` and declare the rules of `id`.
 *
 * It is not an identifier with more members. An identifier inside a relationship gets the resource's `type` when it
 * leaves it out, while a resource object must name it, and a `type` the endpoint does not serve is a conflict, not a
 * validation failure.
 *
 * @since 0.2.0
 */
export abstract class JsonApiResourceObjectDto {
  @Validate(MatchesResourceTypeConstraint, { context: TYPE_CONFLICT })
  @IsString()
  @IsNotEmpty()
  type!: string;

  id?: string;

  static resourceEntity?: ResourceClass;

  static get resourceMetadata(): JsonApiResourceMetadata | undefined {
    return getBoundResourceMetadata(this.resourceEntity);
  }
}

/**
 * Wrapper that also accepts nested attributes for to-one relationship payloads carrying an inline create or update.
 *
 * @since 0.1.0
 */
export class JsonApiDataWrapperDto<
  TAttributes,
  TType extends string = string,
> extends JsonApiResourceIdentifierDto<TType> {
  @ValidateIf((object: JsonApiDataWrapperDto<TAttributes, TType>) => object.id === undefined)
  attributes?: TAttributes;
}

const setClassName = (target: AnyConstructor, name: string): void => {
  Object.defineProperty(target, 'name', { value: name });
};

/**
 * How each id format is validated and documented, beyond the non-empty string `JsonApiResourceIdentifierDto` asks for.
 */
const ID_FORMAT_RULES: Readonly<
  Record<Exclude<ResourceIdFormat, 'string'>, { validator: PropertyDecorator; schema: ApiPropertyOptions }>
> = {
  integer: {
    validator: Matches(INTEGER_ID_PATTERN, { message: '$property must be an integer, written as a string' }),
    schema: { pattern: INTEGER_ID_PATTERN.source },
  },
  uuid: { validator: IsUUID(), schema: { format: 'uuid' } },
};

/**
 * Narrows the `id` of an identifier class to the format of the resource it names. A key that is plain text needs no
 * more than what `JsonApiResourceIdentifierDto` already asks for.
 */
const restrictIdFormat = (prototype: object, entityClass: ResourceClass): void => {
  const format = resolveResourceIdFormat(entityClass);

  if (format === 'string') {
    return;
  }

  const { validator, schema } = ID_FORMAT_RULES[format];

  validator(prototype, 'id');

  ApiProperty({ required: false, type: 'string', ...schema } as ApiPropertyOptions)(prototype, 'id');
};

/**
 * Builds the base of the resource object a document carries as primary data, bound to `entityClass`: its `type` must be
 * the resource's. Its `id` is either `required`, a non-empty string in the format of the resource's key, or
 * `forbidden`, for a document that creates the resource.
 *
 * @since 0.2.0
 */
export function buildJsonApiResourceObjectDtoClass<TEntity extends object>(
  entityClass: ResourceClass<TEntity>,
  options: { id: 'required' | 'forbidden' }
): typeof JsonApiResourceObjectDto {
  const metadata = reflector.get(JsonApiResource, entityClass);

  if (!metadata) {
    throw new Error(`Resource metadata not found. Missing @JsonApiResource() decorator on ${entityClass.name}?`);
  }

  class ResourceObjectDto extends JsonApiResourceObjectDto {
    static override resourceEntity = entityClass;
  }

  const { prototype } = ResourceObjectDto;

  ApiProperty({ type: 'string', enum: [metadata.resourceType] })(prototype, 'type');

  if (options.id === 'forbidden') {
    // Declared so the pipe answers `403` instead of refusing an unknown member, and left out of the schema: no request
    // may carry it.
    IsOptional()(prototype, 'id');

    Validate(ClientGeneratedIdConstraint, { context: FORBIDDEN })(prototype, 'id');

    return ResourceObjectDto;
  }

  IsString()(prototype, 'id');

  IsNotEmpty()(prototype, 'id');

  const format = resolveResourceIdFormat(entityClass);

  const rules = format === 'string' ? undefined : ID_FORMAT_RULES[format];

  rules?.validator(prototype, 'id');

  ApiProperty({ type: 'string', ...rules?.schema } as ApiPropertyOptions)(prototype, 'id');

  return ResourceObjectDto;
}

/**
 * Builds a concrete `JsonApiResourceIdentifierDto` subclass bound to a given entity. Used by the relationship DTO
 * factories.
 *
 * @since 0.1.0
 */
export function buildJsonApiResourceIdentifierDtoClass<TEntity extends object>(
  entityClass: ResourceClass<TEntity>
): typeof JsonApiResourceIdentifierDto {
  const metadata = reflector.get(JsonApiResource, entityClass);

  if (!metadata) {
    throw new Error(`Resource metadata not found. Missing @JsonApiResource() decorator on ${entityClass.name}?`);
  }

  class ResourceIdentifierDto extends JsonApiResourceIdentifierDto {
    static override resourceEntity = entityClass;

    override type = metadata.resourceType;
  }

  ApiProperty({
    required: false,
    enum: [metadata.resourceType],
    default: metadata.resourceType,
    type: 'string',
  })(ResourceIdentifierDto.prototype, 'type');

  restrictIdFormat(ResourceIdentifierDto.prototype, entityClass);

  allowJsonApiMembers(ResourceIdentifierDto.prototype, ['meta']);

  ValidateIf((_object: unknown, value: unknown) => value !== undefined)(ResourceIdentifierDto.prototype, 'lid');

  Validate(NamesResourceByIdConstraint)(ResourceIdentifierDto.prototype, 'lid');

  markJsonApiObject(ResourceIdentifierDto);

  setClassName(ResourceIdentifierDto, `${entityClass.name}IdentifierDto`);

  return ResourceIdentifierDto;
}

/**
 * Builds a to-many relationship DTO: `{ data: IdentifierDto[] }`.
 *
 * @since 0.1.0
 */
export function buildToManyRelationshipDtoClass<TDto extends JsonApiResourceIdentifierDto>(
  IdentifierDtoClass: ClassType<TDto>
): ClassType<{ data: TDto[] }> {
  class ToManyRelationshipDto {
    @NestedArray(IdentifierDtoClass, { required: true })
    data!: TDto[];
  }

  allowJsonApiMembers(ToManyRelationshipDto.prototype, RELATIONSHIP_MEMBERS);

  markJsonApiObject(ToManyRelationshipDto, { data: IdentifierDtoClass });

  setClassName(ToManyRelationshipDto, `${IdentifierDtoClass.name}ToManyRelationshipDto`);

  return ToManyRelationshipDto;
}

/**
 * Builds a to-one relationship DTO: `{ data: IdentifierDto | null }`.
 *
 * With `nullable: false` the linkage must name a resource — `{ data: null }` answers 422 at `…/data` and the schema
 * drops the `nullable` flag. That is the shape of a relationship a write document **requires**: a `null` linkage names
 * nothing, so accepting it would leave the requirement satisfied by a document that supplies no related resource.
 *
 * @since 0.1.0
 */
export function buildToOneRelationshipDtoClass<TDto extends JsonApiResourceIdentifierDto>(
  IdentifierDtoClass: ClassType<TDto>,
  options: { nullable?: boolean } = {}
): ClassType<{ data: TDto | null }> {
  if (options.nullable === false) {
    class RequiredToOneRelationshipDto {
      @Nested(IdentifierDtoClass, { required: true })
      data!: TDto;
    }

    allowJsonApiMembers(RequiredToOneRelationshipDto.prototype, RELATIONSHIP_MEMBERS);

    markJsonApiObject(RequiredToOneRelationshipDto, { data: IdentifierDtoClass });

    setClassName(RequiredToOneRelationshipDto, `${IdentifierDtoClass.name}RequiredToOneRelationshipDto`);

    return RequiredToOneRelationshipDto;
  }

  class ToOneRelationshipDto {
    @ValidateIf((object: { data: TDto | null }) => object.data !== null)
    @Nested(IdentifierDtoClass, { required: true, nullable: true })
    data!: TDto | null;
  }

  allowJsonApiMembers(ToOneRelationshipDto.prototype, RELATIONSHIP_MEMBERS);

  markJsonApiObject(ToOneRelationshipDto, { data: IdentifierDtoClass });

  setClassName(ToOneRelationshipDto, `${IdentifierDtoClass.name}ToOneRelationshipDto`);

  return ToOneRelationshipDto;
}

/**
 * Builds the data wrapper DTO that allows nested attribute payloads on one-to-one relationship creates / updates.
 *
 * @since 0.1.0
 */
export function buildOneToOneDataDtoClass<TAttributes, TEntity extends object>(
  AttributesDtoClass: ClassType<TAttributes>,
  entityClass: ResourceClass<TEntity>
): ClassType<JsonApiDataWrapperDto<TAttributes>> {
  const metadata = reflector.get(JsonApiResource, entityClass);

  if (!metadata) {
    throw new Error(`Resource metadata not found. Missing @JsonApiResource() decorator on ${entityClass.name}?`);
  }

  class OneToOneDataDto extends JsonApiDataWrapperDto<TAttributes> {
    @Validate(IdXorAttributesConstraint)
    __xor__!: true;

    @Nested(AttributesDtoClass, { required: false })
    declare attributes?: TAttributes;

    static override resourceEntity = entityClass;
  }

  restrictIdFormat(OneToOneDataDto.prototype, entityClass);

  setClassName(OneToOneDataDto, `${entityClass.name}OneToOneDataDto`);

  return OneToOneDataDto;
}

/**
 * Builds a relationship DTO whose data field carries the `JsonApiDataWrapperDto` produced by
 * `buildOneToOneDataDtoClass`.
 *
 * @since 0.1.0
 */
export function buildOneToOneRelationshipDtoClass<TAttributes, TType extends string>(
  OneToOneDataDtoClass: ClassType<JsonApiDataWrapperDto<TAttributes, TType>>
): ClassType<{ data: JsonApiDataWrapperDto<TAttributes, TType> | null }> {
  class ToOneRelationshipWithAttributesDto {
    @ValidateIf((object: { data: JsonApiDataWrapperDto<TAttributes, TType> | null }) => object.data !== null)
    @Nested(OneToOneDataDtoClass, { required: true, nullable: true })
    data!: JsonApiDataWrapperDto<TAttributes, TType> | null;
  }

  setClassName(ToOneRelationshipWithAttributesDto, `${OneToOneDataDtoClass.name}RelationshipDto`);

  return ToOneRelationshipWithAttributesDto;
}

/**
 * @since 0.1.0
 */
export type JsonApiRelationship<TType extends string = string> = {
  data: JsonApiResourceIdentifierDto<TType> | JsonApiResourceIdentifierDto<TType>[] | null;
};

/**
 * @since 0.1.0
 */
export type JsonApiRelationshipWithAttributes<TType extends string, TAttributes> = {
  data: JsonApiDataWrapperDto<TAttributes, TType> | null;
};

/**
 * @since 0.1.0
 */
export type JsonApiRelationshipsObject<TRelationshipNames extends string> = {
  [K in TRelationshipNames]: JsonApiRelationship | JsonApiRelationshipWithAttributes<string, Record<string, unknown>>;
};
