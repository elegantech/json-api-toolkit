import { type ArgumentsHost, Catch, HttpStatus, Inject, NotFoundException, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { type IncomingMessage, METHODS, type ServerResponse } from 'node:http';

import {
  type IJsonApiServerErrorReporter,
  JSON_API_SERVER_ERROR_REPORTER,
} from '#/errors/json-api-server-error-reporter.js';

import { JsonApiAllExceptionsFilter } from './json-api-all-exceptions.filter.js';
import { replyWithErrors } from './reply-with-errors.js';

/**
 * The HTTP adapter as this filter reads it — what `HttpAdapterHost` holds: which adapter it is, and the router behind
 * it.
 *
 * @since 0.1.0
 */
export interface IHttpAdapterLike {
  getType(): string;

  getInstance(): unknown;
}

/**
 * The request as this filter reads it: Node's own, plus what both supported adapters add — `path`, the URL's path
 * without its query string, and `baseUrl`, the part of it a mounted middleware sits under. Nest mounts its not-found
 * handler under the global prefix, so there `path` alone lacks that prefix.
 */
type RoutedRequest = IncomingMessage & { baseUrl?: string; path?: string };

/**
 * Methods every routable path answers implicitly (Express maps HEAD onto GET and auto-answers OPTIONS).
 */
const IMPLICIT_METHODS: Record<string, readonly string[]> = { GET: ['HEAD'] };

/**
 * Express apps and the routers of both supported adapters are CALLABLE objects (functions with properties), so both
 * typeofs count as object-like.
 */
const isObjectLike = (value: unknown): value is object =>
  (typeof value === 'object' || typeof value === 'function') && value !== null;

/**
 * A path no real route serves. A route that matches it is a catch-all (e.g. the `/{*path}` handlers Nest registers
 * internally on Express, which answer EVERY method on EVERY path) — it says nothing about a concrete resource, so it
 * must not feed the `Allow` computation.
 */
const CATCH_ALL_PROBE = '/__method-not-allowed-probe__/__none__';

/**
 * The layers of a router: Express's `app.router`, or `@nestjs/platform-node`'s `NodeRouter`. Neither adapter documents
 * them, so every access is guarded and a router change degrades to plain 404s.
 */
const getStack = (router: unknown): readonly unknown[] => {
  if (!isObjectLike(router) || !('stack' in router)) {
    return [];
  }

  const { stack } = router;

  return Array.isArray(stack) ? stack : [];
};

const getExpressRouter = (application: unknown): unknown =>
  isObjectLike(application) && 'router' in application ? application.router : undefined;

const methodsIfLayerMatches = (layer: unknown, path: string): readonly string[] => {
  if (typeof layer !== 'object' || layer === null || !('route' in layer) || !('match' in layer)) {
    return [];
  }

  const { route, match } = layer;

  if (typeof route !== 'object' || route === null || !('methods' in route) || typeof match !== 'function') {
    return [];
  }

  // `router` before 2.3 answers `true` for a match; from 2.3 on, it answers the match itself (an object). Both answer
  // `false` otherwise.
  const matches = (candidate: string): boolean => {
    const result: unknown = Reflect.apply(match, layer, [candidate]);

    return result === true || isObjectLike(result);
  };

  if (!matches(path) || matches(CATCH_ALL_PROBE)) {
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
 * Methods an Express application routes `path` to: each route layer lists its own.
 */
const expressRoutedMethods = (application: unknown, path: string): readonly string[] =>
  getStack(getExpressRouter(application)).flatMap((layer) => methodsIfLayerMatches(layer, path));

/**
 * Whether a route table of `@nestjs/platform-node` routes `method` + `path` to a handler that is not a catch-all's. Its
 * `lookup()` answers `null` for no route, and a match without handlers for a parameter too long; a match carries the
 * registration order (`seqs`) of its handlers, which tells one route from another.
 */
const tableRoutes = (table: unknown, method: string, path: string): boolean => {
  if (!isObjectLike(table) || !('lookup' in table) || typeof table.lookup !== 'function') {
    return false;
  }

  const { lookup } = table;

  const firstHandler = (candidate: string): unknown => {
    const found: unknown = Reflect.apply(lookup, table, [method, candidate]);

    return isObjectLike(found) && 'seqs' in found && Array.isArray(found.seqs) ? found.seqs[0] : undefined;
  };

  const handler = firstHandler(path);

  return handler !== undefined && handler !== firstHandler(CATCH_ALL_PROBE);
};

/**
 * Methods `@nestjs/platform-node` routes `path` to. Its routes live in route tables, which answer a method + path
 * lookup rather than list their methods, so each table is asked once per HTTP method.
 */
const nodeRoutedMethods = (router: unknown, path: string): readonly string[] => {
  const tables = getStack(router).flatMap((layer) => (isObjectLike(layer) && 'table' in layer ? [layer.table] : []));

  return METHODS.filter((method) => tables.some((table) => tableRoutes(table, method, path)));
};

/**
 * How the router of each supported adapter is read, keyed by `getType()`. Any other adapter reads as routing nothing,
 * so its 404s stay 404s.
 */
const ROUTED_METHODS: Readonly<Record<string, (router: unknown, path: string) => readonly string[]>> = {
  express: expressRoutedMethods,
  node: nodeRoutedMethods,
};

/**
 * Every HTTP method the adapter's live router serves for `path` — the dynamic source for the `Allow` header, so it
 * never drifts from the actual routes.
 *
 * @since 0.1.0
 */
export const allowedMethodsForPath = (adapter: IHttpAdapterLike | undefined, path: string): readonly string[] => {
  const explicit =
    adapter === undefined ? [] : (ROUTED_METHODS[adapter.getType()]?.(adapter.getInstance(), path) ?? []);

  const implied = explicit.flatMap((method) => IMPLICIT_METHODS[method] ?? []);

  const all = new Set([...explicit, ...implied, ...(explicit.length > 0 ? ['OPTIONS'] : [])]);

  return [...all].toSorted();
};

/**
 * Upgrades route-level 404s to **405 Method Not Allowed** when the requested path IS served under other methods (RFC
 * 9110 §15.5.6) — Nest itself never emits 405: unmatched method+path pairs all fall through to `NotFoundException`. The
 * `Allow` header is computed from the live router of the HTTP adapter — Express or `@nestjs/platform-node`; any other
 * keeps plain 404s — so read-only resources (or any partial method set) get the correct contract with zero
 * per-controller code.
 *
 * Genuine 404s — unknown paths, and domain 404s thrown by a matched handler (the request method then IS among the
 * allowed ones) — delegate to {@link JsonApiAllExceptionsFilter} for the standard envelope. Registered after the
 * catch-all in `JsonApiModule` (global filters are consulted in reverse registration order, so this one wins for
 * `NotFoundException`).
 *
 * @since 0.1.0
 */
@Catch(NotFoundException)
export class JsonApiNotFoundExceptionFilter extends JsonApiAllExceptionsFilter {
  // The optional dependency is re-declared rather than inherited, and it has to be: Nest reads `@Inject` tokens with
  // `Reflect.getMetadata`, which walks the prototype chain, but reads `@Optional()` markers with
  // `Reflect.getOwnMetadata`, which does not. A subclass therefore inherits the requirement without the permission to
  // go without it, and refuses to instantiate when no reporter is provided. Any subclass of this filter — including
  // one written by a consumer — needs the same declaration.
  //
  // `HttpAdapterHost` is always there in an application; it is optional only so the filter can be built by hand, and
  // without it every 404 stays a 404.
  constructor(
    @Optional() @Inject(JSON_API_SERVER_ERROR_REPORTER) reporter?: IJsonApiServerErrorReporter,
    @Optional() @Inject(HttpAdapterHost) private readonly adapterHost?: HttpAdapterHost
  ) {
    super(reporter);
  }

  override catch(exception: NotFoundException, host: ArgumentsHost): void {
    const context = host.switchToHttp();

    const request = context.getRequest<RoutedRequest>();

    const response = context.getResponse<ServerResponse>();

    const method = request.method ?? '';

    const path = `${request.baseUrl ?? ''}${request.path ?? ''}`;

    const allowed = allowedMethodsForPath(this.adapterHost?.httpAdapter, path);

    if (allowed.length === 0 || (allowed.includes(method) && method !== 'OPTIONS')) {
      super.catch(exception, host);

      return;
    }

    response.setHeader('Allow', allowed.join(', '));

    // Plain OPTIONS also lands here (on Express, the framework's internal
    // catch-all routes shadow its default OPTIONS responder): answer it with
    // the allowed set. `OPTIONS` is synthetic in `allowed` — were an explicit
    // `@Options` handler ever registered, its own responses would win because
    // a matched handler never raises the route-level NotFoundException.
    if (method === 'OPTIONS') {
      response.statusCode = HttpStatus.NO_CONTENT;

      response.end();

      return;
    }

    replyWithErrors(host, HttpStatus.METHOD_NOT_ALLOWED, {
      errors: [
        {
          status: String(HttpStatus.METHOD_NOT_ALLOWED),
          title: 'Method Not Allowed',
          detail: `${method} is not supported by this endpoint; see the Allow header for the supported methods.`,
        },
      ],
    });
  }
}
