import type { ArgumentsHost } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { resolveErrorMediaType } from '#/utils/resolve-error-media-type.js';
import { sendWithoutCharset } from '#/utils/send-without-charset.js';

/**
 * The response as the filters write it: Node's own, plus the `status()` / `json()` helpers that both Express and Nest's
 * Node adapter add on top of it.
 */
type JsonReplyResponse = ServerResponse & { status(code: number): { json(body: unknown): unknown } };

/**
 * Sends an errors document with `status`, labelled for the request's `Accept` — see {@link resolveErrorMediaType}. Every
 * filter of this package answers through here, so no error leaves with a `Content-Type` the client ruled out when it
 * could read another.
 *
 * @internal
 */
export const replyWithErrors = (host: ArgumentsHost, status: number, document: object): void => {
  const context = host.switchToHttp();

  const response = context.getResponse<JsonReplyResponse>();

  response.setHeader('content-type', resolveErrorMediaType(context.getRequest<IncomingMessage>()));

  sendWithoutCharset(response);

  response.status(status).json(document);
};
