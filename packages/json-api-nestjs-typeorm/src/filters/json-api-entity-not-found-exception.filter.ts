import type { Response } from 'express';

import { type ArgumentsHost, Catch, type ExceptionFilter, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EntityNotFoundError, type FindOneOptions, type FindOptionsWhere } from 'typeorm';

import type { IJsonApiError, ResourceClass } from '@elegantech/json-api-core';

import { JSON_API_MEDIA_TYPE } from '#/constants.js';
import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

const reflector = new Reflector();

const isScalarId = (value: unknown): value is string | number => typeof value === 'string' || typeof value === 'number';

const resolveEntityId = (criteria: unknown): string | number | undefined => {
  if (criteria === null || typeof criteria !== 'object') {
    return undefined;
  }

  if ('where' in criteria) {
    const where = (criteria as FindOneOptions<object>).where as FindOptionsWhere<object> | undefined;

    if (!where || typeof where !== 'object') {
      return undefined;
    }

    const directId = (where as Record<string, unknown>).id;

    if (isScalarId(directId)) {
      return directId;
    }

    const candidate = Object.values(where as Record<string, unknown>)[0];

    return isScalarId(candidate) ? candidate : undefined;
  }

  const directId = (criteria as Record<string, unknown>).id;

  if (isScalarId(directId)) {
    return directId;
  }

  const candidate = Object.values(criteria as Record<string, unknown>)[0];

  return isScalarId(candidate) ? candidate : undefined;
};

const resolveResourceType = (entityClass: unknown): string => {
  if (typeof entityClass !== 'function') {
    return 'unknown';
  }

  const metadata = reflector.get(JsonApiResource, entityClass as ResourceClass);

  return metadata?.resourceType ?? 'unknown';
};

/**
 * The two fields this filter reads off a TypeORM `EntityNotFoundError`, whichever module instance built it.
 */
export interface IEntityNotFoundErrorLike {
  readonly entityClass: unknown;
  readonly criteria: unknown;
}

/**
 * Structural recognition of TypeORM's `EntityNotFoundError` — deliberately NOT `instanceof`.
 *
 * A runtime tree can end up with two physical copies of `typeorm` (a prune that re-resolves an optional peer
 * differently for some importers materialises the same version twice), and then the class object this package imports
 * is not the one the DataSource throws: `@Catch(EntityNotFoundError)` silently stops matching and every 404 leaves as a
 * 500. `name` is a getter over `constructor.name` in TypeORM's error base, so it identifies the error across instances;
 * the two fields are checked so an unrelated error that happens to carry the name is not dressed up as a missing
 * resource.
 */
export const isEntityNotFoundError = (exception: unknown): exception is IEntityNotFoundErrorLike =>
  exception instanceof Error &&
  exception.name === 'EntityNotFoundError' &&
  'entityClass' in exception &&
  'criteria' in exception;

/**
 * The JSON:API `404` error object for a missing resource.
 */
export const buildEntityNotFoundError = (exception: IEntityNotFoundErrorLike): IJsonApiError => {
  const id = resolveEntityId(exception.criteria) ?? 'unknown';

  const type = resolveResourceType(exception.entityClass);

  return {
    status: '404',
    code: 'EntityNotFound',
    title: 'Resource Not Found',
    detail: `Resource '${id}' of type '${type}' does not exist.`,
    meta: { value: { id } },
  };
};

@Catch(EntityNotFoundError)
export class JsonApiEntityNotFoundExceptionFilter implements ExceptionFilter<EntityNotFoundError> {
  catch(exception: EntityNotFoundError, host: ArgumentsHost): void {
    const context = host.switchToHttp();

    const response = context.getResponse<Response>();

    response.setHeader('content-type', JSON_API_MEDIA_TYPE);

    response.status(HttpStatus.NOT_FOUND).json({ errors: [buildEntityNotFoundError(exception)] });
  }
}
