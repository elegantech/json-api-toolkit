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

import type { ClassType, JsonApiResourceMetadata, ResourceClass } from '@elegantech/json-api-core';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';
import { Nested, NestedArray } from '#/utils/class-validator-decorators.js';
import { type ResourceIdFormat, resolveResourceIdFormat } from '#/utils/resource-id-format.js';

const reflector = new Reflector();

type AnyConstructor = new (...args: never[]) => unknown;

interface IResourceIdentifierConstructor {
  readonly resourceEntity?: ResourceClass;
  readonly resourceMetadata?: JsonApiResourceMetadata;
}

type ResourceIdentifierConstructorWithMetadata = AnyConstructor & IResourceIdentifierConstructor;

const isResourceIdentifierConstructor = (value: unknown): value is ResourceIdentifierConstructorWithMetadata =>
  typeof value === 'function' && ('resourceEntity' in value || 'resourceMetadata' in value);

const getResourceMetadata = (object: object): JsonApiResourceMetadata | undefined => {
  const constructor = object.constructor;

  if (!isResourceIdentifierConstructor(constructor)) {
    return undefined;
  }

  return constructor.resourceMetadata;
};

@ValidatorConstraint({ name: 'MatchesResourceType', async: false })
export class MatchesResourceTypeConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const metadata = getResourceMetadata(args.object);

    if (!metadata) {
      return true;
    }

    return metadata.resourceType === value;
  }

  defaultMessage(args: ValidationArguments): string {
    const metadata = getResourceMetadata(args.object);

    return metadata ? `Type must be '${metadata.resourceType}'.` : 'Type does not match the resource.';
  }
}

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
 */
export const RELATIONSHIP_MEMBERS: readonly string[] = ['meta', 'links'];

/**
 * What a resource object may carry beside `attributes` / `relationships`.
 */
export const RESOURCE_OBJECT_MEMBERS: readonly string[] = ['meta', 'links'];

/**
 * What a **write** document may carry beside `data`.
 *
 * Deliberately **not** the same list as the `DOCUMENT_MEMBERS` inside `@elegantech/json-api-core`'s
 * `json-api-pointer.ts`: that one includes `included`, because an error may name it, while a request document must
 * never carry it. Do not cross-import one for the other.
 */
export const DOCUMENT_MEMBERS: readonly string[] = ['meta', 'links', 'jsonapi'];

/**
 * Declares members JSON:API allows on a kind of object but this layer neither reads nor validates. Declaring them is
 * what lets a client round-trip a document it just read: validation drops them before the handler runs, instead of
 * refusing the request over a member the spec permits.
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

      if (isResourceIdentifierConstructor(constructor)) {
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
    if (!this.resourceEntity) {
      return undefined;
    }

    const metadata = reflector.get(JsonApiResource, this.resourceEntity);

    if (!metadata) {
      throw new Error(
        `Resource metadata not found. Missing @JsonApiResource() decorator on ${this.resourceEntity.name}?`
      );
    }

    return metadata;
  }
}

/**
 * Wrapper that also accepts nested attributes for to-one relationship payloads carrying an inline create or update.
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
 * Digits, with an optional sign: how a document spells the id of a resource keyed by an integer.
 */
const INTEGER_ID_PATTERN = /^-?\d+$/;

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
 * Builds a concrete `JsonApiResourceIdentifierDto` subclass bound to a given entity. Used by the relationship DTO
 * factories.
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

  setClassName(ResourceIdentifierDto, `${entityClass.name}IdentifierDto`);

  return ResourceIdentifierDto;
}

/**
 * Builds a to-many relationship DTO: `{ data: IdentifierDto[] }`.
 */
export function buildToManyRelationshipDtoClass<TDto extends JsonApiResourceIdentifierDto>(
  IdentifierDtoClass: ClassType<TDto>
): ClassType<{ data: TDto[] }> {
  class ToManyRelationshipDto {
    @NestedArray(IdentifierDtoClass, { required: true })
    data!: TDto[];
  }

  allowJsonApiMembers(ToManyRelationshipDto.prototype, RELATIONSHIP_MEMBERS);

  setClassName(ToManyRelationshipDto, `${IdentifierDtoClass.name}ToManyRelationshipDto`);

  return ToManyRelationshipDto;
}

/**
 * Builds a to-one relationship DTO: `{ data: IdentifierDto | null }`.
 *
 * With `nullable: false` the linkage must name a resource — `{ data: null }` answers 422 at `…/data` and the schema
 * drops the `nullable` flag. That is the shape of a relationship a write document **requires**: a `null` linkage names
 * nothing, so accepting it would leave the requirement satisfied by a document that supplies no related resource.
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

    setClassName(RequiredToOneRelationshipDto, `${IdentifierDtoClass.name}RequiredToOneRelationshipDto`);

    return RequiredToOneRelationshipDto;
  }

  class ToOneRelationshipDto {
    @ValidateIf((object: { data: TDto | null }) => object.data !== null)
    @Nested(IdentifierDtoClass, { required: true, nullable: true })
    data!: TDto | null;
  }

  allowJsonApiMembers(ToOneRelationshipDto.prototype, RELATIONSHIP_MEMBERS);

  setClassName(ToOneRelationshipDto, `${IdentifierDtoClass.name}ToOneRelationshipDto`);

  return ToOneRelationshipDto;
}

/**
 * Builds the data wrapper DTO that allows nested attribute payloads on one-to-one relationship creates / updates.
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

export type JsonApiRelationship<TType extends string = string> = {
  data: JsonApiResourceIdentifierDto<TType> | JsonApiResourceIdentifierDto<TType>[] | null;
};

export type JsonApiRelationshipWithAttributes<TType extends string, TAttributes> = {
  data: JsonApiDataWrapperDto<TAttributes, TType> | null;
};

export type JsonApiRelationshipsObject<TRelationshipNames extends string> = {
  [K in TRelationshipNames]: JsonApiRelationship | JsonApiRelationshipWithAttributes<string, Record<string, unknown>>;
};
