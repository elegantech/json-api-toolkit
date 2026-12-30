import { ApiHideProperty, ApiProperty, OmitType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  registerDecorator,
  ValidateNested,
  type ValidationDecoratorOptions,
  type ValidationOptions,
} from 'class-validator';

import { JSON_API_FILTER_CONSTRAINT } from '#/constants.js';
import {
  isPlainObject,
  isValidJsonApiFilter,
  type JsonApiFieldsDto,
  type JsonApiFilterDto,
} from '@elegantech/json-api-core';

import { JsonApiPageDto } from './json-api-page.dto.js';

// Facade parity: the filter dialect (operators + grammar) lives in
// @elegantech/json-api-core under its `query` sub-barrel.
export {
  ALLOWED_OPERATORS,
  FILTER_OPERATORS,
  type FilterOp,
  isOperatorObject,
  isPlainObject,
  isValidJsonApiFilter,
  type JsonApiFieldsDto,
  type JsonApiFilterDto,
} from '@elegantech/json-api-core';

/**
 * Class-validator decorator guarding the `filter` query param shape: rejects stray `$`-prefixed keys outside operator
 * leaves and malformed `$or` groups.
 *
 * It also marks the `filter` of a query DTO as one to translate: the pipes of this package read its URL names
 * (`filter[age][gte]`) into that shape before validating it.
 *
 * @since 0.1.0
 */
export function IsJsonApiFilter(validationOptions: ValidationOptions = {}) {
  return function (object: object, propertyName: string): void {
    const options: ValidationDecoratorOptions = {
      name: JSON_API_FILTER_CONSTRAINT,
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          if (value === null) {
            return true;
          }

          if (!isPlainObject(value)) {
            return false;
          }

          return isValidJsonApiFilter(value);
        },
        defaultMessage(): string {
          return 'Invalid filter: write it as "filter[field]=value" or "filter[field][operator]=value".';
        },
      },
    };

    registerDecorator(options);
  };
}

/**
 * Swagger reference for the supported `filter[field][operator]=value` operators. Surfaced by the query-params OpenAPI
 * decorators.
 *
 * @since 0.1.0
 * @since 0.4.0 Names each operator without the `$` prefix.
 */
export class JsonApiFilterOperators {
  @ApiProperty({ required: false, description: 'Equality match.', example: 'filter[field][eq]=value' })
  eq?: string;

  @ApiProperty({ required: false, description: 'Not-equal match.', example: 'filter[field][ne]=value' })
  ne?: string;

  @ApiProperty({ required: false, description: 'Greater-than match.', example: 'filter[field][gt]=10' })
  gt?: string;

  @ApiProperty({ required: false, description: 'Greater-than-or-equal match.', example: 'filter[field][gte]=10' })
  gte?: string;

  @ApiProperty({ required: false, description: 'Less-than match.', example: 'filter[field][lt]=10' })
  lt?: string;

  @ApiProperty({ required: false, description: 'Less-than-or-equal match.', example: 'filter[field][lte]=10' })
  lte?: string;

  @ApiProperty({ required: false, description: 'Case-sensitive substring match.', example: 'filter[field][like]=foo' })
  like?: string;

  @ApiProperty({
    required: false,
    description: 'Case-insensitive substring match.',
    example: 'filter[field][ilike]=foo',
  })
  ilike?: string;

  @ApiProperty({
    required: false,
    description: 'Match any JSONB dictionary value by equality (Postgres only).',
    example: 'filter[field][valueInAnyKeyEq]=foo',
  })
  valueInAnyKeyEq?: string;

  @ApiProperty({
    required: false,
    description: 'Match any JSONB dictionary value by case-sensitive substring (Postgres only).',
    example: 'filter[field][valueInAnyKeyLike]=foo',
  })
  valueInAnyKeyLike?: string;

  @ApiProperty({
    required: false,
    description: 'Match any JSONB dictionary value by case-insensitive substring (Postgres only).',
    example: 'filter[field][valueInAnyKeyIlike]=foo',
  })
  valueInAnyKeyIlike?: string;

  @ApiProperty({ required: false, description: 'Membership match.', example: 'filter[field][in]=1,2,3' })
  in?: string;

  @ApiProperty({ required: false, description: 'Range match.', example: 'filter[field][between]=10,20' })
  between?: string;

  @ApiProperty({ required: false, description: 'Null check.', example: 'filter[field][isnull]=true' })
  isnull?: string;
}

/**
 * Collection query parameters: pagination + `include`, `sort`, `fields`, `filter`. Members are hidden from the model
 * schema (`@ApiHideProperty`) and documented instead as discrete `@ApiQuery` params by the query-params decorators.
 *
 * @since 0.1.0
 */
export class JsonApiQueryParamsDto {
  /**
   * Comma-separated relation paths, e.g. `include=author,comments.author`.
   */
  @IsOptional()
  @ApiHideProperty()
  @IsString()
  include?: string;

  /**
   * Comma-separated sort fields; `-field` for descending, e.g. `sort=-createdAt,name`.
   */
  @IsOptional()
  @ApiHideProperty()
  @IsString()
  sort?: string;

  /**
   * Sparse fieldsets, e.g. `fields[users]=name,email`. Each value is split into a string array keyed by resource type.
   *
   * @see {@link https://jsonapi.org/format/1.1/#fetching-sparse-fieldsets}
   */
  @IsOptional()
  @ApiHideProperty()
  @IsObject({
    message: (args) => `Query param '${args.property}' must be a JSON:API fields object`,
  })
  @Transform((params) => {
    const value: unknown = params.value;

    if (!isPlainObject(value)) {
      return value;
    }

    const result: JsonApiFieldsDto = {};

    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === 'string') {
        result[key] = entry
          .split(',')
          .map((field) => field.trim())
          .filter(Boolean);
      } else if (Array.isArray(entry)) {
        result[key] = entry.map(String);
      } else {
        result[key] = [];
      }
    }

    return result;
  })
  fields?: JsonApiFieldsDto;

  /**
   * `page[number]=1&page[size]=25`.
   */
  @IsOptional()
  @ApiHideProperty()
  @ValidateNested()
  @Type(() => JsonApiPageDto)
  page?: JsonApiPageDto;

  /**
   * Filter object, e.g. `filter[name]=foo`, `filter[age][gte]=18`, `filter[or][0][...]`. A handler reads it with `$`
   * operators and nested relations (`{ age: { $gte: '18' } }`), like a filter built in code.
   */
  @IsOptional()
  @ApiHideProperty()
  @IsObject()
  @IsJsonApiFilter()
  filter?: JsonApiFilterDto;
}

/**
 * Single-resource query parameters: `include`, `fields`, `filter` (no `sort` / `page` — a member fetch returns at most
 * one resource).
 *
 * @since 0.1.0
 */
export class JsonApiSingleQueryParamsDto extends OmitType(JsonApiQueryParamsDto, ['sort', 'page'] as const) {}

/**
 * Delete query parameters: the single-resource set plus `forceDelete` — `?forceDelete=true` performs a hard delete. By
 * default resources are soft-deleted when the entity supports it (services may still refuse hard deletes per
 * resource).
 *
 * @since 0.1.0
 */
export class JsonApiDeleteQueryParamsDto extends JsonApiSingleQueryParamsDto {
  @IsOptional()
  @ApiHideProperty()
  @Transform((params) => {
    const rawValue: unknown = params.value;

    if (rawValue === true || rawValue === 'true' || rawValue === '1' || rawValue === 1) {
      return true;
    }

    if (rawValue === false || rawValue === 'false' || rawValue === '0' || rawValue === 0) {
      return false;
    }

    return rawValue;
  })
  @IsBoolean()
  forceDelete?: boolean;
}
