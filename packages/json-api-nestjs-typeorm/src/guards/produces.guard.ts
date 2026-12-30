import type { IncomingMessage } from 'node:http';

import { type CanActivate, type ExecutionContext, HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import accepts from 'accepts';

import type { IJsonApiError } from '@elegantech/json-api-core';

import { JSON_API_PRODUCES_METADATA } from '#/constants.js';

/**
 * The media type `@Produces()` declares for the route — the handler's own, or else its controller's.
 *
 * @since 0.1.0
 */
export const readProducedMediaType = (reflector: Reflector, context: ExecutionContext): string | undefined =>
  reflector.getAllAndOverride<string | undefined>(JSON_API_PRODUCES_METADATA, [
    context.getHandler(),
    context.getClass(),
  ]);

/**
 * Answers `406` when the request's `Accept` does not admit the media type `@Produces()` declares.
 *
 * Negotiates with the `accepts` package, the one Express uses internally, so a request without `Accept`, or with a
 * wildcard that covers the media type, is admitted.
 *
 * @since 0.1.0
 */
@Injectable()
export class ProducesGuard implements CanActivate {
  // Explicit `@Inject`: a type-only import of `Reflector` would erase it from `design:paramtypes`.
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const mediaType = readProducedMediaType(this.reflector, context);

    const request = context.switchToHttp().getRequest<IncomingMessage>();

    if (mediaType === undefined || accepts(request).type(mediaType) !== false) {
      return true;
    }

    const error: IJsonApiError = {
      status: String(HttpStatus.NOT_ACCEPTABLE),
      code: 'NotAcceptable',
      title: 'Not Acceptable',
      detail: `This endpoint only produces '${mediaType}'.`,
      source: { header: 'accept' },
    };

    throw new HttpException({ errors: [error] }, HttpStatus.NOT_ACCEPTABLE);
  }
}
