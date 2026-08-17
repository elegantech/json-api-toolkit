import { SetMetadata } from '@nestjs/common';

import { JSON_API_RAW_BODY_METADATA } from '#/constants.js';

/**
 * Marks a request-body DTO **class** as a raw (non-JSON:API) document — flat and camelCase, with no `data` envelope
 * (e.g. the OAuth 2.0-flat `/auth/*` bodies).
 *
 * The {@link JsonApiValidationPipe} reads this off the validated `metatype`, so validation errors on such a body get
 * plain RFC 6901 JSON Pointers rooted at the body (`/credentials/password`) instead of JSON:API resource pointers
 * (`/data/attributes/credentials/password`). It is honoured by the global pipe and any param-level instance alike,
 * since both receive the same `metatype`.
 *
 * The request-side counterpart of {@link JsonApiRawResponse}.
 */
export const JsonApiRawBody = (): ClassDecorator => SetMetadata(JSON_API_RAW_BODY_METADATA, true);
