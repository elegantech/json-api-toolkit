import { Query } from '@nestjs/common';

import type { ResourceClass } from '@elegantech/json-api-core';

import { JsonApiSingleQueryParamsDto } from '#/dto/json-api-query-params.dto.js';
import { JsonApiQueryParamsPipe } from '#/pipes/json-api-query-params.pipe.js';

/**
 * Binds JSON:API single-resource query params (`include` / `fields` / `filter`) to a DTO parameter, transforming +
 * validating them (so `fields` is parsed into arrays and `page` into a nested DTO) — the global pipe is validate-only,
 * so the transform is opted into here. The OpenAPI `@ApiQuery` docs are emitted by the route decorator
 * (`@JsonApiFetchResource`). The `entity` arg is kept for call-site symmetry.
 *
 * When the class of the parameter is missing from its metadata, because it was imported as a type or the build emits
 * none, the query is validated against `JsonApiSingleQueryParamsDto`. A subclass with validators of its own is used as
 * is.
 */
export const JsonApiResourceQueryParams = <TEntity extends object>(
  _entity: ResourceClass<TEntity>
): ParameterDecorator => Query(new JsonApiQueryParamsPipe(JsonApiSingleQueryParamsDto));
