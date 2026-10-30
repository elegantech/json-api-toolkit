import { type ArgumentsHost, HttpStatus, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { allowedMethodsForPath, JsonApiNotFoundExceptionFilter } from './json-api-not-found-exception.filter.js';

const fakeLayer = (path: string, methods: Record<string, boolean>): unknown => ({
  route: { path, methods },
  match: (candidate: string) => candidate === path,
});

const appWithRoutes = (...layers: unknown[]): unknown => ({ router: { stack: layers } });

// Same mock shape as the sibling filter specs: only the members the filter
// touches, double-cast onto the framework interface.
const createContext = (application: unknown, method: string, path: string, baseUrl = '') => {
  const json = vi.fn();

  const status = vi.fn().mockReturnValue({ json });

  const setHeader = vi.fn();

  const end = vi.fn();

  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ app: application, method, baseUrl, path, headers: {} }),
      getResponse: () => ({ status, setHeader, json, end }),
    }),
  } as unknown as ArgumentsHost;

  return { host, json, status, setHeader, end };
};

describe('allowedMethodsForPath', () => {
  it('collects the methods of every matching layer, plus HEAD for GET and OPTIONS', () => {
    const app = appWithRoutes(fakeLayer('/v1/units', { get: true }), fakeLayer('/v1/units', { post: true }));

    expect(allowedMethodsForPath(app, '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS', 'POST']);
  });

  it('ignores catch-all layers (they match every path and answer every method)', () => {
    const catchAll = { route: { path: '/{*path}', methods: { get: true, post: true, put: true } }, match: () => true };

    const app = appWithRoutes(catchAll, fakeLayer('/v1/units', { get: true }));

    expect(allowedMethodsForPath(app, '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS']);

    expect(allowedMethodsForPath(app, '/nope')).toEqual([]);
  });

  it('introspects function-shaped apps and routers (Express apps are callables)', () => {
    const router = Object.assign(vi.fn(), { stack: [fakeLayer('/v1/units', { get: true })] });

    const application = Object.assign(vi.fn(), { router });

    expect(allowedMethodsForPath(application, '/v1/units')).toEqual(['GET', 'HEAD', 'OPTIONS']);
  });

  it('returns empty for unknown paths and for un-introspectable routers', () => {
    expect(allowedMethodsForPath(appWithRoutes(fakeLayer('/v1/units', { get: true })), '/nope')).toEqual([]);

    expect(allowedMethodsForPath({}, '/v1/units')).toEqual([]);

    expect(allowedMethodsForPath(undefined, '/v1/units')).toEqual([]);
  });
});

describe('JsonApiNotFoundExceptionFilter', () => {
  const filter = new JsonApiNotFoundExceptionFilter();

  const exception = new NotFoundException('Cannot POST /v1/units');

  it('upgrades to 405 + Allow when the path exists under other methods', () => {
    const { host, json, status, setHeader } = createContext(
      appWithRoutes(fakeLayer('/v1/units', { get: true })),
      'POST',
      '/v1/units'
    );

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
    const { host, status, setHeader, end } = createContext(
      appWithRoutes(fakeLayer('/v1/units', { get: true })),
      'OPTIONS',
      '/v1/units'
    );

    filter.catch(exception, host);

    expect(setHeader).toHaveBeenCalledWith('Allow', 'GET, HEAD, OPTIONS');

    expect(status).toHaveBeenCalledWith(HttpStatus.NO_CONTENT);

    expect(end).toHaveBeenCalled();
  });

  it('keeps the 404 envelope for unknown paths', () => {
    const { host, json, status } = createContext(appWithRoutes(), 'GET', '/nope');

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
    const { host, status, setHeader } = createContext(
      appWithRoutes(fakeLayer('/v1/units', { get: true })),
      'GET',
      '/v1/units'
    );

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    expect(setHeader).not.toHaveBeenCalledWith('Allow', expect.anything());
  });

  it('reads the path a mounted not-found handler sees together with its mount path (the global prefix)', () => {
    const { host, setHeader } = createContext(
      appWithRoutes(fakeLayer('/v1/units', { get: true })),
      'POST',
      '/units',
      '/v1'
    );

    filter.catch(exception, host);

    expect(setHeader).toHaveBeenCalledWith('Allow', 'GET, HEAD, OPTIONS');
  });
});
