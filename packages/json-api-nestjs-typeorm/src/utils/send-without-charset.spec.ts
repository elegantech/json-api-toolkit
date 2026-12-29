import { createServer, type Server, type ServerResponse } from 'node:http';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { sendWithoutCharset } from './send-without-charset.js';

const JSON_API = 'application/vnd.api+json';

const PROFILE = 'profile="https://example.com/profile"';

describe('sendWithoutCharset', () => {
  let server: Server | undefined;

  afterEach(() => {
    server?.close();

    server = undefined;
  });

  /**
   * The `Content-Type` a client receives from a response that `write` prepares and that ends with no call to
   * `writeHead`, as the HTTP adapters end theirs.
   */
  const contentTypeOf = async (write: (response: ServerResponse) => void): Promise<string | undefined> => {
    server = createServer((_request, response) => {
      write(response);

      response.end('{}');
    });

    const { headers } = await request(server).get('/');

    return headers['content-type'];
  };

  // The order Express follows: the header gets its charset after the package asked for none.
  it('removes a charset added after the call', async () => {
    const contentType = await contentTypeOf((response) => {
      response.setHeader('content-type', JSON_API);

      sendWithoutCharset(response);

      response.setHeader('content-type', `${JSON_API}; charset=utf-8`);
    });

    expect(contentType).toBe(JSON_API);
  });

  it.each([
    [`${JSON_API}; ${PROFILE}; charset=utf-8`],
    [`${JSON_API}; charset="utf-8"; ${PROFILE}`],
    [`${JSON_API};charset=UTF-8;${PROFILE}`],
  ])('keeps the other parameters of %s', async (sent) => {
    const contentType = await contentTypeOf((response) => {
      response.setHeader('content-type', sent);

      sendWithoutCharset(response);
    });

    expect(contentType?.replaceAll(' ', '')).toBe(`${JSON_API};${PROFILE}`);
  });

  it('leaves a response labelled with another media type as it is', async () => {
    const contentType = await contentTypeOf((response) => {
      sendWithoutCharset(response);

      response.setHeader('content-type', 'application/json; charset=utf-8');
    });

    expect(contentType).toBe('application/json; charset=utf-8');
  });

  it('wraps a response once, however many times it is called', async () => {
    let wrappedOnce = false;

    const contentType = await contentTypeOf((response) => {
      sendWithoutCharset(response);

      const wrapped = response.writeHead;

      sendWithoutCharset(response);

      wrappedOnce = response.writeHead === wrapped;

      response.setHeader('content-type', `${JSON_API}; charset=utf-8`);
    });

    expect(wrappedOnce).toBe(true);

    expect(contentType).toBe(JSON_API);
  });
});
