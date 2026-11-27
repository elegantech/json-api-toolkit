import { type ArgumentsHost, HttpStatus, NotFoundException } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';

import {
  allowedMethodsForPath,
  type IHttpAdapterLike,
  JsonApiNotFoundExceptionFilter,
} from './json-api-not-found-exception.filter.js';

const fakeLayer = (path: string, methods: Record<string, boolean>): unknown => ({
  route: { path, methods },
  match: (candidate: string) => candidate === path,
});

/**
 * A route layer of `router` 2.3 and later, whose `match()` answers the match itself instead of `true`.
 */
const fakeLayerWithMatchObject = (path: string, methods: Record<string, boolean>): unknown => ({
  route: { path, methods },
  match: (candidate: string) => (candidate === path ? { params: {}, path, keys: [], pattern: path } : false),
});

const appWithRoutes = (...layers: unknown[]): unknown => ({ router: { stack: layers } });

const expressAdapter = (application: unknown): IHttpAdapterLike => ({
  getType: () => 'express',
  getInstance: () => application,
});

/**
 * A route table of `@nestjs/platform-node` as the filter reads it: `lookup()` answers the registration order of the
 * route a method + path reaches, falling back to `catchAll` when one is given.
 */
const fakeTable = (routes: Record<string, Record<string, number>>, catchAll?: Record<string, number>): unknown => ({
  lookup: (method: string, path: string) => {
    const seq = routes[path]?.[method] ?? catchAll?.[method];

    return seq === undefined ? null : { handlers: [vi.fn()], params: {}, seqs: [seq] };
  },
});

const nodeAdapter = (...tables: unknown[]): IHttpAdapterLike => {
  // `NodeRouter` is callable, like an Express app.
  const router = Object.assign(vi.fn(), { stack: [{ handler: vi.fn() }, ...tables.map((table) => ({ table }))] });

  return { getType: () => 'node', getInstance: () => router };
};

const hostFor = (adapter: IHttpAdapterLike): HttpAdapterHost => {
  const adapterHost = new HttpAdapterHost();

  adapterHost.httpAdapter = adapter as HttpAdapterHost['httpAdapter'];

  return adapterHost;
};

// Same mock shape as the sibling filter specs: only the members the filter
// touches, double-cast onto the framework interface.
const createContext = (method: string, path: string, baseUrl = '') => {
  const json = vi.fn();

  const status = vi.fn().mockReturnValue({ json });

  const setHeader = vi.fn();

  const end = vi.fn();

  const response = { status, setHeader, json, end, statusCode: HttpStatus.OK };

  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ method, baseUrl, path, headers: {} }),
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  return { host, json, status, setHeader, end, response };
};

describe('allowedMethodsForPath', () => {
  describe('on Express', () => {
    it('collects the methods of every matching layer, plus HEAD for GET and OPTIONS', () => {
      const app = appWithRoutes(fakeLayer('/v1/units', { get: true }), fakeLayer('/v1/units', { post: true }));

      expect(allowedMethodsForPath(expressAdapter(app), '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS', 'POST']);
    });

    it('ignores catch-all layers (they match every path and answer every method)', () => {
      const catchAll = {
        route: { path: '/{*path}', methods: { get: true, post: true, put: true } },
        match: () => true,
      };

      const adapter = expressAdapter(appWithRoutes(catchAll, fakeLayer('/v1/units', { get: true })));

      expect(allowedMethodsForPath(adapter, '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS']);

      expect(allowedMethodsForPath(adapter, '/nope')).toEqual([]);
    });

    it('reads the match object that `router` 2.3 answers in place of `true`', () => {
      const catchAll = {
        route: { path: '/{*path}', methods: { get: true, post: true, put: true } },
        match: (candidate: string) => ({
          params: { path: [candidate] },
          path: candidate,
          keys: ['path'],
          pattern: '/{*path}',
        }),
      };

      const adapter = expressAdapter(appWithRoutes(catchAll, fakeLayerWithMatchObject('/v1/units', { get: true })));

      expect(allowedMethodsForPath(adapter, '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS']);

      expect(allowedMethodsForPath(adapter, '/nope')).toEqual([]);
    });

    it('introspects function-shaped apps and routers (Express apps are callables)', () => {
      const router = Object.assign(vi.fn(), { stack: [fakeLayer('/v1/units', { get: true })] });

      const application = Object.assign(vi.fn(), { router });

      expect(allowedMethodsForPath(expressAdapter(application), '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS']);
    });

    it('returns empty for unknown paths and for un-introspectable routers', () => {
      const adapter = expressAdapter(appWithRoutes(fakeLayer('/v1/units', { get: true })));

      expect(allowedMethodsForPath(adapter, '/nope')).toEqual([]);

      expect(allowedMethodsForPath(expressAdapter({}), '/v1/units')).toEqual([]);

      expect(allowedMethodsForPath(expressAdapter(null), '/v1/units')).toEqual([]);
    });
  });

  describe('on @nestjs/platform-node', () => {
    it('asks every route table of the router for each method', () => {
      const adapter = nodeAdapter(
        fakeTable({ '/v1/units': { GET: 1, HEAD: 1 } }),
        fakeTable({ '/v1/units': { POST: 2 } })
      );

      expect(allowedMethodsForPath(adapter, '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS', 'POST']);

      expect(allowedMethodsForPath(adapter, '/nope')).toEqual([]);
    });

    it('ignores a catch-all route, which every path reaches', () => {
      const adapter = nodeAdapter(fakeTable({ '/v1/units': { GET: 2 } }, { GET: 1, POST: 1 }));

      expect(allowedMethodsForPath(adapter, '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS']);

      expect(allowedMethodsForPath(adapter, '/nope')).toEqual([]);
    });

    it('reads a match without handlers (a parameter too long) as no route', () => {
      const tooLong = { lookup: () => ({ handlers: [], params: {}, seqs: [] }) };

      expect(allowedMethodsForPath(nodeAdapter(tooLong), '/v1/units')).toEqual([]);
    });

    it('returns empty for un-introspectable routers', () => {
      expect(allowedMethodsForPath({ getType: () => 'node', getInstance: () => ({}) }, '/v1/units')).toEqual([]);

      expect(allowedMethodsForPath(nodeAdapter({ lookup: 'not a function' }), '/v1/units')).toEqual([]);
    });
  });

  it('returns empty for any other adapter, and without one', () => {
    const fastify: IHttpAdapterLike = { getType: () => 'fastify', getInstance: () => appWithRoutes() };

    expect(allowedMethodsForPath(fastify, '/v1/units')).toEqual([]);

    expect(allowedMethodsForPath(undefined, '/v1/units')).toEqual([]);
  });
});

describe('JsonApiNotFoundExceptionFilter', () => {
  const filter = new JsonApiNotFoundExceptionFilter(
    undefined,
    hostFor(expressAdapter(appWithRoutes(fakeLayer('/v1/units', { get: true }))))
  );

  const exception = new NotFoundException('Cannot POST /v1/units');

  it('upgrades to 405 + Allow when the path exists under other methods', () => {
    const { host, json, status, setHeader } = createContext('POST', '/v1/units');

    filter.catch(exception, host);

    expect(setHeader).toHaveBeenCalledWith('Allow', 'GET, HEAD, OPTIONS');

    expect(status).toHaveBeenCalledWith(HttpStatus.METHOD_NOT_ALLOWED);

    expect(json).toHaveBeenCalledWith({
      errors: [
        {
          status: '405',
          title: 'Method Not Allowed',
          detail: 'POST is not supported by this endpoint; see the Allow header for the supported methods.',
        },
      ],
    });
  });

  it('answers plain OPTIONS with 204 + Allow on a served path', () => {
    const { host, setHeader, end, response } = createContext('OPTIONS', '/v1/units');

    filter.catch(exception, host);

    expect(setHeader).toHaveBeenCalledWith('Allow', 'GET, HEAD, OPTIONS');

    expect(response.statusCode).toBe(HttpStatus.NO_CONTENT);

    expect(end).toHaveBeenCalled();
  });

  it('keeps the 404 envelope for unknown paths', () => {
    const { host, json, status } = createContext('GET', '/nope');

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    expect(json).toHaveBeenCalledWith({
      errors: [
        {
          status: '404',
          title: 'NotFoundException',
          detail: 'Cannot POST /v1/units',
        },
      ],
    });
  });

  it('keeps the 404 envelope for domain 404s on a matched route', () => {
    const { host, status, setHeader } = createContext('GET', '/v1/units');

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    expect(setHeader).not.toHaveBeenCalledWith('Allow', expect.anything());
  });

  it('reads the path a mounted not-found handler sees together with its mount path (the global prefix)', () => {
    const { host, setHeader } = createContext('POST', '/units', '/v1');

    filter.catch(exception, host);

    expect(setHeader).toHaveBeenCalledWith('Allow', 'GET, HEAD, OPTIONS');
  });

  it('keeps every 404 a 404 when built without the adapter host', () => {
    const { host, status, setHeader } = createContext('POST', '/v1/units');

    new JsonApiNotFoundExceptionFilter().catch(exception, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    expect(setHeader).not.toHaveBeenCalledWith('Allow', expect.anything());
  });
});
