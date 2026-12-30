import { applyDecorators } from '@nestjs/common';
import { ApiProperty, type ApiPropertyOptions } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDefined, IsObject, IsOptional, ValidateNested } from 'class-validator';

import type { ClassType } from '@elegantech/json-api-core';

/**
 * Property-level composite decorator for a single nested DTO object. Joins the `IsObject` + `ValidateNested` + `Type`
 * validation triple with the matching `@ApiProperty`, so the nested class is validated, transformed, and documented
 * from one decorator.
 *
 * The second argument is Swagger's `ApiPropertyOptions`: `required` drives both the presence validator (`@IsDefined` /
 * `@IsOptional`) and the OpenAPI `required` flag, while every other field (`nullable`, `description`, `example`, …)
 * flows straight through to `@ApiProperty`. The explicit `Type(() => TargetClass)` is what lets `class-transformer`
 * instantiate the nested class so `ValidateNested` can recurse into it.
 *
 * Runtime nullability (accepting a literal `null`) is a separate concern: pair this with `@ValidateIf((_, value) =>
 * value !== null)` — `nullable` here only documents it in the schema, mirroring how the to-one relationship DTOs allow
 * a `null` `data`.
 *
 * @since 0.1.0
 */
export function Nested<T>(TargetClass: ClassType<T>, apiPropertyOptions: ApiPropertyOptions = {}): PropertyDecorator {
  const extra: PropertyDecorator[] = [];

  if (apiPropertyOptions.required === true) {
    extra.push(IsDefined({ always: true }));
  } else if (apiPropertyOptions.required === false) {
    extra.push(IsOptional({ always: true }));
  }

  return applyDecorators(
    ...extra,
    IsObject({ always: true }),
    ValidateNested({ always: true }),
    Type(() => TargetClass),
    ApiProperty({ type: () => TargetClass, ...apiPropertyOptions })
  );
}

/**
 * Property-level composite decorator for an array of nested DTO objects — the to-many counterpart of {@link Nested}.
 * Joins `IsArray` + `ValidateNested({ each: true })` + `Type` with `@ApiProperty({ type: () => [TargetClass] })`, so
 * every element is validated against `TargetClass` and the array is documented. `apiPropertyOptions` behaves as in
 * {@link Nested}.
 *
 * @since 0.1.0
 */
export function NestedArray<T>(
  TargetClass: ClassType<T>,
  apiPropertyOptions: ApiPropertyOptions = {}
): PropertyDecorator {
  const extra: PropertyDecorator[] = [];

  if (apiPropertyOptions.required === true) {
    extra.push(IsDefined({ always: true }));
  } else if (apiPropertyOptions.required === false) {
    extra.push(IsOptional({ always: true }));
  }

  return applyDecorators(
    ...extra,
    IsArray({ always: true }),
    ValidateNested({ each: true, always: true }),
    Type(() => TargetClass),
    ApiProperty({ type: () => [TargetClass], ...apiPropertyOptions })
  );
}
