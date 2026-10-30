import type { Request, Response } from 'express';

import { type ArgumentsHost, Catch, HttpStatus, Inject, NotFoundException, Optional } from '@nestjs/common';

import {
  type IJsonApiServerErrorReporter,
  JSON_API_SERVER_ERROR_REPORTER,
} from '#/errors/json-api-server-error-reporter.js';

import { JsonApiAllExceptionsFilter } from './json-api-all-exceptions.filter.js';
import { replyWithErrors } from './reply-with-errors.js';

/**
 * Methods every routable path answers implicitly (Express maps HEAD onto GET and auto-answers OPTIONS).
 */
const IMPLICIT_METHODS: Record<string, readonly string[]> = { GET: ['HEAD'] };

/**
 * Express apps and routers are CALLABLE objects (functions with properties), so both typeofs count as object-like.
 */
const isObjectLike = (value: unknown): value is object =>
  (typeof value === 'object' || typeof value === 'function') && value !== null;

/**
 * Shape of the Express router internals this filter introspects — every access is guarded, so a router change degrades
 * to plain 404s.
 */
const getRouterStack = (application: unknown): readonly unknown[] => {
  if (!isObjectLike(application) || !('router' in application)) {
    return [];
  }

  const { router } = application;

  if (!isObjectLike(router) || !('stack' in router)) {
    return [];
  }

  const { stack } = router;

  return Array.isArray(stack) ? stack : [];
};

/**
 * A path no real route serves. Layers that match it are catch-alls (e.g. the `/{*path}` handlers Nest registers
 * internally, which answer EVERY method on EVERY path) — they say nothing about a concrete resource, so they must not
 * feed the `Allow` computation.
 */
const CATCH_ALL_PROBE = '/__method-not-allowed-probe__/__none__';

const methodsIfLayerMatches = (layer: unknown, path: string): readonly string[] => {
  if (typeof layer !== 'object' || layer === null || !('route' in layer) || !('match' in layer)) {
    return [];
  }

  const { route, match } = layer;

  if (typeof route !== 'object' || route === null || !('methods' in route) || typeof match !== 'function') {
    return [];
  }

  const matches: unknown = Reflect.apply(match, layer, [path]);

  if (matches !== true || Reflect.apply(match, layer, [CATCH_ALL_PROBE]) === true) {
    return [];
  }

  const { methods } = route;

  if (typeof methods !== 'object' || methods === null) {
    return [];
  }

  return Object.entries(methods)
    .filter(([, enabled]) => enabled === true)
    .map(([method]) => method.toUpperCase());
};

/**
 * Every HTTP method the live Express router serves for `path` — the dynamic source for the `Allow` header, so it never
 * drifts from the actual routes.
 */
export const allowedMethodsForPath = (application: unknown, path: string): readonly string[] => {
  const explicit = getRouterStack(application).flatMap((layer) => methodsIfLayerMatches(layer, path));

  const implied = explicit.flatMap((method) => IMPLICIT_METHODS[method] ?? []);

  const all = new Set([...explicit, ...implied, ...(explicit.length > 0 ? ['OPTIONS'] : [])]);

  return [...all].toSorted();
};

/**
 * Upgrades route-level 404s to **405 Method Not Allowed** when the requested path IS served under other methods (RFC
 * 9110 §15.5.6) — Nest itself never emits 405: unmatched method+path pairs all fall through to `NotFoundException`. The
 * `Allow` header is computed from the live router table, so read-only resources (or any partial method set) get the
 * correct contract with zero per-controller code.
 *
 * Genuine 404s — unknown paths, and domain 404s thrown by a matched handler (the request method then IS among the
 * allowed ones) — delegate to {@link JsonApiAllExceptionsFilter} for the standard envelope. Registered after the
 * catch-all in `JsonApiModule` (global filters are consulted in reverse registration order, so this one wins for
 * `NotFoundException`).
 */
@Catch(NotFoundException)
export class JsonApiNotFoundExceptionFilter extends JsonApiAllExceptionsFilter {
  // The optional dependency is re-declared rather than inherited, and it has to be: Nest reads `@Inject` tokens with
  // `Reflect.getMetadata`, which walks the prototype chain, but reads `@Optional()` markers with
  // `Reflect.getOwnMetadata`, which does not. A subclass therefore inherits the requirement without the permission to
  // go without it, and refuses to instantiate when no reporter is provided. Any subclass of this filter — including
  // one written by a consumer — needs the same declaration.
  constructor(@Optional() @Inject(JSON_API_SERVER_ERROR_REPORTER) reporter?: IJsonApiServerErrorReporter) {
    super(reporter);
  }

  override catch(exception: NotFoundException, host: ArgumentsHost): void {
    const context = host.switchToHttp();

    const request = context.getRequest<Request>();

    const response = context.getResponse<Response>();

    // Nest mounts its not-found handler under the global prefix, and a mounted middleware sees `path` relative to
    // its mount: the prefix is in `baseUrl`.
    const allowed = allowedMethodsForPath(request.app, `${request.baseUrl}${request.path}`);

    if (allowed.length === 0 || (allowed.includes(request.method) && request.method !== 'OPTIONS')) {
      super.catch(exception, host);

      return;
    }

    response.setHeader('Allow', allowed.join(', '));

    // Plain OPTIONS also lands here (the framework's internal catch-all
    // routes shadow Express's default OPTIONS responder): answer it with the
    // allowed set. `OPTIONS` is synthetic in `allowed` — were an explicit
    // `@Options` handler ever registered, its own responses would win because
    // a matched handler never raises the route-level NotFoundException.
    if (request.method === 'OPTIONS') {
      response.status(HttpStatus.NO_CONTENT);

      response.end();

      return;
    }

    replyWithErrors(host, HttpStatus.METHOD_NOT_ALLOWED, {
      errors: [
        {
          status: String(HttpStatus.METHOD_NOT_ALLOWED),
          title: 'Method Not Allowed',
          detail: `${request.method} is not supported by this endpoint; see the Allow header for the supported methods.`,
        },
      ],
    });
  }
}
