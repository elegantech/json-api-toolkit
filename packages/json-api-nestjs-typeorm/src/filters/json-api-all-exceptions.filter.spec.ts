import { type ArgumentsHost, HttpException, HttpStatus, Logger, NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JSON_API_MEDIA_TYPE } from '../constants.js';
import { JsonApiAllExceptionsFilter } from './json-api-all-exceptions.filter.js';

const createContext = () => {
  const json = vi.fn();

  const status = vi.fn().mockReturnValue({ json });

  const setHeader = vi.fn();

  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status, setHeader }) }),
  } as unknown as ArgumentsHost;

  return { host, json, status, setHeader };
};

describe('JsonApiAllExceptionsFilter', () => {
  const filter = new JsonApiAllExceptionsFilter();

  // The filter logs 5xx with their stack (expected behaviour); silence it so the
  // deliberate `boom` error below doesn't print to stderr during a passing run.
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('wraps an unknown (non-HTTP) error as a 500 JSON:API envelope', () => {
    const { host, json, status, setHeader } = createContext();

    filter.catch(new Error('boom'), host);

    expect(setHeader).toHaveBeenCalledWith('content-type', JSON_API_MEDIA_TYPE);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);

    expect(json).toHaveBeenCalledWith({
      errors: [
        {
          status: '500',
          code: 'InternalServerError',
          title: 'Internal Server Error',
          detail: 'An unexpected error occurred.',
        },
      ],
    });
  });

  it('passes through an HttpException whose body is already a JSON:API envelope', () => {
    const { host, json, status } = createContext();

    const envelope = { errors: [{ status: '401', code: 'auth/MISSING_API_KEY', title: 'Unauthorized' }] };

    filter.catch(new HttpException(envelope, HttpStatus.UNAUTHORIZED), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.UNAUTHORIZED);

    expect(json).toHaveBeenCalledWith(envelope);
  });

  // A runtime tree carrying two copies of `typeorm` hands this filter an
  // EntityNotFoundError whose class object is NOT the one the dedicated filter
  // is bound to, so `@Catch(EntityNotFoundError)` never matches. Reproduced here
  // with a same-shaped, same-named class from a different module — a missing
  // resource must still answer 404, never 500.
  class EntityNotFoundError extends Error {
    constructor(
      readonly entityClass: unknown,
      readonly criteria: unknown
    ) {
      super('Could not find any entity');
    }

    override get name(): string {
      return this.constructor.name;
    }
  }

  it('maps a foreign-instance EntityNotFoundError to 404', () => {
    const { host, json, status, setHeader } = createContext();

    filter.catch(new EntityNotFoundError(class Sample {}, { id: 'e0d9f4c2' }), host);

    expect(setHeader).toHaveBeenCalledWith('content-type', JSON_API_MEDIA_TYPE);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    expect(json).toHaveBeenCalledWith({
      errors: [
        {
          status: '404',
          code: 'EntityNotFound',
          title: 'Resource Not Found',
          detail: "Resource 'e0d9f4c2' of type 'unknown' does not exist.",
          meta: { value: { id: 'e0d9f4c2' } },
        },
      ],
    });
  });

  it('still 500s an error that only borrows the name', () => {
    const { host, status } = createContext();

    const impostor = new Error('boom');

    impostor.name = 'EntityNotFoundError';

    filter.catch(impostor, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
  });

  it('wraps a plain HttpException using its status and message', () => {
    const { host, json, status } = createContext();

    filter.catch(new NotFoundException('Nope'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    expect(json).toHaveBeenCalledWith({
      errors: [{ status: '404', title: 'NotFoundException', detail: 'Nope' }],
    });
  });
});
