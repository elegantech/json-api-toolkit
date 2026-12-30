import type { IncomingMessage } from 'node:http';

import accepts from 'accepts';

import { JSON_API_MEDIA_TYPE } from '#/constants.js';

const JSON_MEDIA_TYPE = 'application/json';

/**
 * The `Content-Type` of an error response, chosen from the request's `Accept`.
 *
 * The body is always a JSON:API errors document; only its label changes. It is labelled `application/json` when the
 * client accepts that but not `application/vnd.api+json`, so the client can still read why it was refused. Every other
 * case — an `Accept` that admits neither included — is labelled JSON:API: RFC 9110 lets a server disregard an `Accept`
 * it cannot satisfy, and every error the API sends then shares one format.
 *
 * Negotiates with the `accepts` package, the one Express uses internally. It reads only the request's headers, so it
 * works on any Nest HTTP adapter built on Node's `http` module.
 *
 * @since 0.1.0
 */
export const resolveErrorMediaType = (request: IncomingMessage): string => {
  const negotiator = accepts(request);

  const acceptsJsonApi = negotiator.type(JSON_API_MEDIA_TYPE) !== false;

  const acceptsJson = negotiator.type(JSON_MEDIA_TYPE) !== false;

  return acceptsJson && !acceptsJsonApi ? JSON_MEDIA_TYPE : JSON_API_MEDIA_TYPE;
};
