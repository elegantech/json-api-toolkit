import {
  type ArgumentsHost,
  BadRequestException,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JSON_API_MEDIA_TYPE } from '../constants.js';
import { nestOlderThan } from '../test-support/nest-version.js';
import { JsonApiAllExceptionsFilter } from './json-api-all-exceptions.filter.js';

const createContext = (accept?: string) => {
  const json = vi.fn();

  const status = vi.fn().mockReturnValue({ json });

  const setHeader = vi.fn();

  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ headers: accept === undefined ? {} : { accept } }),
      getResponse: () => ({ status, setHeader }),
    }),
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

  // NestJS 12 serializes `errorCode` into the exception body, which is what JSON:API's
  // `code` member means. Without this mapping the feature dies at this filter.
  it.skipIf(nestOlderThan(12))("carries an HttpException's errorCode into the JSON:API code member", () => {
    const { host, json } = createContext();

    filter.catch(new BadRequestException('Password is too weak', { errorCode: 'WEAK_PASSWORD' }), host);

    expect(json).toHaveBeenCalledWith({
      errors: [{ status: '400', code: 'WEAK_PASSWORD', title: 'BadRequestException', detail: 'Password is too weak' }],
    });
  });

  it('omits `code` entirely when the exception carries none', () => {
    const { host, json } = createContext();

    filter.catch(new BadRequestException('plain'), host);

    expect(json).toHaveBeenCalledWith({
      errors: [{ status: '400', title: 'BadRequestException', detail: 'plain' }],
    });
  });

  it('passes through an HttpException whose body is already a JSON:API envelope', () => {
    const { host, json, status } = createContext();

    const envelope = { errors: [{ status: '401', code: 'auth/MISSING_API_KEY', title: 'Unauthorized' }] };

    filter.catch(new HttpException(envelope, HttpStatus.UNAUTHORIZED), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.UNAUTHORIZED);

    expect(json).toHaveBeenCalledWith(envelope);
  });

  it('labels the errors document application/json for a client that accepts JSON but not JSON:API', () => {
    const { host, json, setHeader } = createContext('application/json');

    filter.catch(new BadRequestException('plain'), host);

    expect(setHeader).toHaveBeenCalledWith('content-type', 'application/json');

    // Same document either way: only its label follows `Accept`.
    expect(json).toHaveBeenCalledWith({
      errors: [{ status: '400', title: 'BadRequestException', detail: 'plain' }],
    });
  });

  it('keeps the JSON:API label for a client that admits it', () => {
    const { host, setHeader } = createContext(`application/json, ${JSON_API_MEDIA_TYPE}`);

    filter.catch(new BadRequestException('plain'), host);

    expect(setHeader).toHaveBeenCalledWith('content-type', JSON_API_MEDIA_TYPE);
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

  // What `assertResolvableId` raises. The code tells it from a resource that is gone, which a client cannot fix.
  it('gives an id the key could never hold a code of its own', () => {
    const { host, json, status } = createContext();

    const exception = Object.assign(new EntityNotFoundError(class Sample {}, { id: 'undefined' }), {
      idDefect: 'it must be an integer',
    });

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    expect(json).toHaveBeenCalledWith({
      errors: [
        {
          status: '404',
          code: 'json-api/INVALID_RESOURCE_ID',
          title: 'Resource Not Found',
          detail: "Id 'undefined' of type 'unknown' is not valid: it must be an integer.",
          meta: { value: { id: 'undefined' } },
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

  // A domain exception that clamps an upstream failure says nothing on its own; the log line has to carry the chain.
  it('logs a 5xx with its whole cause chain, as text', () => {
    const { host } = createContext();

    const errorSpy = vi.spyOn(Logger.prototype, 'error');

    const root = new Error('token: expected object, received null');

    filter.catch(
      new InternalServerErrorException('down', { cause: new Error('client failed', { cause: root }) }),
      host
    );

    expect(errorSpy).toHaveBeenCalledWith(
      'Unhandled 500 error',
      expect.stringMatching(
        /^InternalServerErrorException: down\n[\s\S]*\ncaused by: Error: client failed\n[\s\S]*\ncaused by: Error: token: expected object, received null\n/u
      )
    );
  });

  it('wraps a plain HttpException using its status and message', () => {
    const { host, json, status } = createContext();

    filter.catch(new NotFoundException('Nope'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

    expect(json).toHaveBeenCalledWith({
      errors: [{ status: '404', title: 'NotFoundException', detail: 'Nope' }],
    });
  });

  // The seam an application wires its error tracking to. Everything below 500 is
  // deliberately out of its reach: those are answers, not failures.
  describe('with a server error reporter', () => {
    const report = vi.fn();

    const reporting = new JsonApiAllExceptionsFilter({ report });

    beforeEach(() => {
      report.mockClear();
    });

    it('reports a non-HTTP error once, as a 500, with the host', () => {
      const { host } = createContext();

      const error = new Error('boom');

      reporting.catch(error, host);

      expect(report).toHaveBeenCalledTimes(1);

      // The host goes through untouched: deriving the request or the user from it
      // is the application's business, not this package's.
      expect(report).toHaveBeenCalledWith(error, HttpStatus.INTERNAL_SERVER_ERROR, host);
    });

    it('reports a 5xx HttpException with its own status', () => {
      const { host } = createContext();

      const error = new InternalServerErrorException('down');

      reporting.catch(error, host);

      expect(report).toHaveBeenCalledWith(error, HttpStatus.INTERNAL_SERVER_ERROR, host);
    });

    it('does not report a 4xx HttpException', () => {
      const { host } = createContext();

      reporting.catch(new NotFoundException('Nope'), host);

      expect(report).not.toHaveBeenCalled();
    });

    it('does not report an already-formed 4xx JSON:API envelope', () => {
      const { host } = createContext();

      const envelope = { errors: [{ status: '401', code: 'unauthorized', title: 'Unauthorized' }] };

      reporting.catch(new HttpException(envelope, HttpStatus.UNAUTHORIZED), host);

      expect(report).not.toHaveBeenCalled();
    });

    it('leaves the structural EntityNotFoundError path alone, which answers 404', () => {
      const { host, status } = createContext();

      reporting.catch(new EntityNotFoundError(class Sample {}, { id: 'e0d9f4c2' }), host);

      expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);

      expect(report).not.toHaveBeenCalled();
    });
  });

  it('keeps working with no reporter provided', () => {
    const { host, status } = createContext();

    // The constructor argument is optional: without a provider Nest passes nothing.
    expect(() => new JsonApiAllExceptionsFilter().catch(new Error('boom'), host)).not.toThrow();

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
  });
});
