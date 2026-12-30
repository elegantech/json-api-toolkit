import type { IncomingMessage } from 'node:http';

import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';

import { JsonApiHttpException } from '#/errors/json-api-http.exception.js';
import { buildUnsupportedQueryParameterError } from '#/errors/unsupported-query-parameter.js';

/**
 * Where NestJS keeps the arguments of a handler, and the kind it gives to the ones `@Query()` declares. Its own
 * constants are not imported, so that nothing here depends on a path inside `@nestjs/common`; a spec compares the two.
 *
 * @internal
 */
export const ROUTE_ARGUMENTS_METADATA = '__routeArguments__';

/**
 * @internal
 */
export const QUERY_ARGUMENT_KIND = 4;

/**
 * The request as this guard reads it: Node's own, plus the `query` object the HTTP adapter parses.
 */
type QueryRequest = IncomingMessage & { query?: Record<string, unknown> };

/**
 * Answers `400` to the query parameters a JSON:API route does not read, which are otherwise ignored without a word.
 *
 * Validation covers a handler that takes the whole query, with `@JsonApiCollectionQueryParams()` or a `@Query()` of its
 * own: the class says what it supports, and the pipes refuse the rest. This guard covers the others: a handler with no
 * `@Query()` reads no parameter, and one with `@Query('name')` reads the ones it names. The route decorators attach it,
 * so it needs neither `@JsonApiController` nor `JsonApiModule`.
 *
 * @since 0.10.0
 */
@Injectable()
export class JsonApiQueryParametersGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const sent = Object.keys(context.switchToHttp().getRequest<QueryRequest>().query ?? {});

    if (sent.length === 0) {
      return true;
    }

    const routeArguments = (Reflect.getMetadata(
      ROUTE_ARGUMENTS_METADATA,
      context.getClass(),
      context.getHandler().name
    ) ?? {}) as Record<string, { data?: unknown }>;

    const queryArguments = Object.entries(routeArguments)
      .filter(([key]) => key.startsWith(`${QUERY_ARGUMENT_KIND}:`))
      .map(([, argument]) => argument);

    // The whole query goes to the handler, and what it supports is for its class and the pipes to say.
    if (queryArguments.some(({ data }) => data === undefined)) {
      return true;
    }

    const read = new Set(queryArguments.map(({ data }) => String(data)));

    const unsupported = sent.filter((parameter) => !read.has(parameter));

    if (unsupported.length > 0) {
      throw new JsonApiHttpException(
        unsupported.map((parameter) => buildUnsupportedQueryParameterError(parameter)),
        HttpStatus.BAD_REQUEST
      );
    }

    return true;
  }
}
