import { Query } from '@nestjs/common';

import type { ResourceClass } from '@elegantech/json-api-core';

import { JsonApiValidationPipe } from '#/pipes/json-api-validation.pipe.js';

/**
 * Binds JSON:API single-resource query params (`include` / `fields` / `filter`) to a DTO parameter, transforming +
 * validating them (so `fields` is parsed into arrays and `page` into a nested DTO) — the global pipe is validate-only,
 * so the transform is opted into here. The OpenAPI `@ApiQuery` docs are emitted by the route decorator
 * (`@JsonApiFetchResource`). The `entity` arg is kept for call-site symmetry.
 */
export const JsonApiResourceQueryParams = <TEntity extends object>(
  _entity: ResourceClass<TEntity>
): ParameterDecorator => Query(new JsonApiValidationPipe({ transform: true }));
