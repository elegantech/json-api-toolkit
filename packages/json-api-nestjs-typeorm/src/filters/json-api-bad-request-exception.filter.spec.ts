import { type ArgumentsHost, BadRequestException, HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { JSON_API_MEDIA_TYPE } from '../constants.js';
import { JsonApiBadRequestExceptionFilter } from './json-api-bad-request-exception.filter.js';

// Same mock shape as the sibling filter specs: only the members the filter
// touches, double-cast onto the framework interface.
const createContext = () => {
  const json = vi.fn();

  const status = vi.fn().mockReturnValue({ json });

  const setHeader = vi.fn();

  const host = {
    switchToHttp: () => ({ getRequest: () => ({ headers: {} }), getResponse: () => ({ status, setHeader }) }),
  } as unknown as ArgumentsHost;

  return { host, json, status, setHeader };
};

describe('JsonApiBadRequestExceptionFilter', () => {
  const filter = new JsonApiBadRequestExceptionFilter();

  it('maps class-validator array messages to per-field 422 errors', () => {
    const { host, json, status, setHeader } = createContext();

    const exception = new BadRequestException({
      message: ['name should not be empty', 'data.property attributes.email must be an email'],
      error: 'Bad Request',
      statusCode: 400,
    });

    filter.catch(exception, host);

    expect(setHeader).toHaveBeenCalledWith('content-type', JSON_API_MEDIA_TYPE);

    // The response keeps the thrown 400 — only the per-field error objects say 422.
    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);

    expect(json).toHaveBeenCalledWith({
      errors: [
        {
          status: '422',
          source: { pointer: '/name' },
          title: 'Invalid Attribute',
          detail: 'name should not be empty',
        },
        {
          status: '422',
          source: { pointer: '/data/attributes/email' },
          title: 'Invalid Attribute',
          detail: 'data.property attributes.email must be an email',
        },
      ],
    });
  });

  it('keeps a string message as a non-field Bad Request, with no source', () => {
    const { host, json, status } = createContext();

    filter.catch(new BadRequestException('Soft delete is not supported for this resource.'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);

    expect(json).toHaveBeenCalledWith({
      errors: [
        {
          status: '400',
          title: 'Bad Request',
          detail: 'Soft delete is not supported for this resource.',
        },
      ],
    });

    const [envelope] = json.mock.calls[0] as [{ errors: object[] }];

    expect(envelope.errors[0]).not.toHaveProperty('source');
  });
});
