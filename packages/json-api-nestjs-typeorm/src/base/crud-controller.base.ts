import type { ObjectLiteral } from 'typeorm';

import type { CrudServiceBase } from './crud-service.base.js';

/**
 * Abstract HTTP controller for JSON:API CRUD resources. Subclasses pair with a `CrudServiceBase` instance and apply the
 * JSON:API method decorators (`@JsonApiFetchResourceCollection`, etc.) to expose findAll / findOne / create / update /
 * remove / restore endpoints plus to-many relationship sub-routes.
 *
 * @since 0.1.0
 */
export abstract class CrudControllerBase<
  TEntity extends ObjectLiteral,
  TService extends CrudServiceBase<TEntity> = CrudServiceBase<TEntity>,
> {
  protected constructor(protected readonly service: TService) {}
}
