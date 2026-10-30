import { HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';

import type { IJsonApiError } from '@elegantech/json-api-core';

import type { IJsonApiNegotiationOptions } from '../json-api-module-options.js';

import { JSON_API_MEDIA_TYPE } from '../constants.js';
import { Produces } from '../decorators/produces.decorator.js';
import { buildHttpContext, type IHttpRequestInput } from '../test-support/http-context.js';
import { JsonApiIncomingHeadersGuard } from './json-api-incoming-headers.guard.js';

class ResourceController {
  handle(): object {
    return {};
  }

  @Produces('application/json')
  document(): object {
    return {};
  }
}

const body = { data: { type: 'articles', attributes: {} } };

const contentLength = String(JSON.stringify(body).length);

const runGuard = (
  input: IHttpRequestInput,
  negotiation?: IJsonApiNegotiationOptions,
  handler: () => object = ResourceController.prototype.handle
) => {
  const { context, request } = buildHttpContext(input, ResourceController, handler);

  const guard = new JsonApiIncomingHeadersGuard(negotiation === undefined ? {} : { negotiation }, new Reflector());

  return { result: guard.canActivate(context), request };
};

const rejectionOf = async (promise: Promise<unknown>): Promise<HttpException> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) {
      return error;
    }

    throw error;
  }

  throw new Error('Expected the guard to refuse the request.');
};

describe('JsonApiIncomingHeadersGuard', () => {
  it('admits a GET that accepts JSON:API', async () => {
    await expect(runGuard({ headers: { accept: JSON_API_MEDIA_TYPE } }).result).resolves.toBe(true);
  });

  it('admits a POST that sends and accepts JSON:API', async () => {
    const { result } = runGuard({
      method: 'POST',
      headers: { accept: JSON_API_MEDIA_TYPE, 'content-type': JSON_API_MEDIA_TYPE, 'content-length': contentLength },
      body,
    });

    await expect(result).resolves.toBe(true);
  });

  it('refuses with 406 a GET whose Accept rules out JSON:API', async () => {
    const error = await rejectionOf(runGuard({ headers: { accept: 'application/json' } }).result);

    expect(error.getStatus()).toBe(406);

    expect(error.getResponse()).toMatchObject({
      errors: [{ status: '406', code: 'includesJsonApiMediaType', source: { header: 'accept' } }],
    });
  });

  it.each([undefined, '', '*/*'])('refuses with 406 a GET stating no preference (Accept %j)', async (accept) => {
    const error = await rejectionOf(runGuard({ headers: accept === undefined ? {} : { accept } }).result);

    expect(error.getStatus()).toBe(406);

    // A missing header fails `isDefined` as well, so the count varies; what each error says does not.
    const { errors } = error.getResponse() as { errors: IJsonApiError[] };

    expect(errors).not.toHaveLength(0);

    expect(errors).toEqual(errors.map(() => expect.objectContaining({ status: '406', source: { header: 'accept' } })));
  });

  it('refuses with 415 a POST whose Content-Type is not JSON:API', async () => {
    const { result } = runGuard({
      method: 'POST',
      headers: { accept: JSON_API_MEDIA_TYPE, 'content-type': 'application/json', 'content-length': contentLength },
      body,
    });

    const error = await rejectionOf(result);

    expect(error.getStatus()).toBe(415);

    expect(error.getResponse()).toMatchObject({ errors: [{ status: '415', source: { header: 'content-type' } }] });
  });

  it('refuses with 400 a POST whose Accept and Content-Type both rule out JSON:API, carrying both errors', async () => {
    const { result } = runGuard({
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'content-length': contentLength },
      body,
    });

    const error = await rejectionOf(result);

    expect(error.getStatus()).toBe(400);

    expect(error.getResponse()).toEqual({
      errors: [
        expect.objectContaining({ status: '415', source: { header: 'content-type' } }),
        expect.objectContaining({ status: '406', source: { header: 'accept' } }),
      ],
    });
  });

  it('fails as a server error, naming the missing parser, when no body parser read a JSON:API body', async () => {
    const { result } = runGuard({
      method: 'POST',
      headers: { accept: JSON_API_MEDIA_TYPE, 'content-type': JSON_API_MEDIA_TYPE, 'content-length': contentLength },
    });

    // Not an HttpException: the global filter answers it as a 500 without the message, and logs the message.
    await expect(result).rejects.not.toBeInstanceOf(HttpException);

    await expect(result).rejects.toThrow(/useBodyParser/u);
  });

  describe('negotiation options', () => {
    it.each([undefined, '', '*/*'])(
      'reads a request stating no preference (Accept %j) as JSON:API with noPreferenceAsJsonApi',
      async (accept) => {
        const { result, request } = runGuard(
          { headers: accept === undefined ? {} : { accept } },
          { noPreferenceAsJsonApi: true }
        );

        await expect(result).resolves.toBe(true);

        // The interceptor decides from the same header, so the rewrite is what gets the response serialized.
        expect(request.headers.accept).toBe(JSON_API_MEDIA_TYPE);
      }
    );

    it('reads Accept: application/json as JSON:API with plainJsonAsJsonApi', async () => {
      const { result, request } = runGuard({ headers: { accept: 'application/json' } }, { plainJsonAsJsonApi: true });

      await expect(result).resolves.toBe(true);

      expect(request.headers.accept).toBe(JSON_API_MEDIA_TYPE);
    });

    it('keeps each option to its own case', async () => {
      const plainJson = await rejectionOf(
        runGuard({ headers: { accept: 'application/json' } }, { noPreferenceAsJsonApi: true }).result
      );

      expect(plainJson.getStatus()).toBe(406);

      const noPreference = await rejectionOf(runGuard({ headers: {} }, { plainJsonAsJsonApi: true }).result);

      expect(noPreference.getStatus()).toBe(406);
    });

    it('never relaxes the Content-Type side', async () => {
      const { result } = runGuard(
        {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json', 'content-length': contentLength },
          body,
        },
        { noPreferenceAsJsonApi: true, plainJsonAsJsonApi: true }
      );

      const error = await rejectionOf(result);

      expect(error.getStatus()).toBe(415);
    });
  });

  it('lets through a route that declares another media type with @Produces()', async () => {
    const { result } = runGuard(
      { headers: { accept: 'application/json' } },
      undefined,
      ResourceController.prototype.document
    );

    await expect(result).resolves.toBe(true);
  });
});
