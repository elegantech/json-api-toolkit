import type { ServerResponse } from 'node:http';

import { includesJsonApiMediaType } from '@elegantech/json-api-core';

/**
 * A `charset` parameter, with the semicolon before it: quoted or not, wherever it is among the others.
 */
const CHARSET_PARAMETER = /;\s*charset\s*=\s*(?:"[^"]*"|[^;]*)/giu;

const patched = new WeakSet<ServerResponse>();

/**
 * Keeps `charset` out of the `Content-Type` of a JSON:API response, which takes no parameter other than `ext` and
 * `profile`.
 *
 * Express adds one to every string body, inside `res.send()`: after the interceptor and the filters have set the
 * header, and right before the headers are written. So the header is corrected at that last moment, in `writeHead`,
 * which Node also calls when a response ends without it. The other parameters stay, and so does a response that by then
 * is labelled with another media type, such as an error answered as `application/json`.
 *
 * @internal
 */
export const sendWithoutCharset = (response: ServerResponse): void => {
  if (patched.has(response)) {
    return;
  }

  patched.add(response);

  const writeHead = response.writeHead;

  response.writeHead = function writeHeadWithoutCharset(
    this: ServerResponse,
    ...parameters: Parameters<ServerResponse['writeHead']>
  ): ServerResponse {
    const contentType = this.getHeader('content-type');

    if (typeof contentType === 'string' && includesJsonApiMediaType(contentType)) {
      this.setHeader('content-type', contentType.replaceAll(CHARSET_PARAMETER, ''));
    }

    return writeHead.apply(this, parameters);
  } as ServerResponse['writeHead'];
};
