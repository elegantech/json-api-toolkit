import { Query } from '@nestjs/common';

import type { ResourceClass } from '@elegantech/json-api-core';

import { JsonApiValidationPipe } from '#/pipes/json-api-validation.pipe.js';

/**
 * Binds JSON:API collection query params (`page` / `sort` / `filter` / `include` / `fields`) to a DTO parameter,
 * transforming + validating them (so `fields` is parsed into arrays and `page` into a nested DTO) — the global pipe is
 * validate-only, so the transform is opted into here. The OpenAPI `@ApiQuery` docs are emitted by the route decorator
 * (`@JsonApiFetchResourceCollection`). The `entity` arg is kept for call-site symmetry.
 */
export const JsonApiCollectionQueryParams = <TEntity extends object>(
  _entity: ResourceClass<TEntity>
): ParameterDecorator => Query(new JsonApiValidationPipe({ transform: true }));
