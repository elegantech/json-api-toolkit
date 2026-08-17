import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';

import { JsonApiAllExceptionsFilter } from '#/filters/json-api-all-exceptions.filter.js';
import { JsonApiBadRequestExceptionFilter } from '#/filters/json-api-bad-request-exception.filter.js';
import { JsonApiEntityNotFoundExceptionFilter } from '#/filters/json-api-entity-not-found-exception.filter.js';
import { JsonApiNotFoundExceptionFilter } from '#/filters/json-api-not-found-exception.filter.js';
import { JsonApiUnprocessableEntityExceptionFilter } from '#/filters/json-api-unprocessable-entity-exception.filter.js';
import { JsonApiInterceptor } from '#/interceptors/json-api.interceptor.js';
import { JsonApiValidationPipe } from '#/pipes/json-api-validation.pipe.js';

/**
 * Plugs the JSON:API request/response pipeline into a Nest application.
 *
 * Registers a global `ValidationPipe` that emits JSON:API error envelopes, the response interceptor that wraps domain
 * payloads with the canonical envelope, the type-specific exception filters that convert
 * `UnprocessableEntityException`, `BadRequestException`, and TypeORM `EntityNotFoundError` into JSON:API errors, and a
 * catch-all filter that converts everything else (plain `HttpException`s, unknown errors → 500) into the same
 * envelope.
 *
 * Apps consume the module by importing it once at the root.
 */
@Module({
  providers: [
    { provide: APP_PIPE, useClass: JsonApiValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: JsonApiInterceptor },
    // Catch-all — registered FIRST: Nest consults global filters in reverse
    // registration order, so the last registered matching filter wins. Putting
    // the catch-all first makes the type-specific filters below take
    // precedence; it then only handles what they don't (unknown errors → 500,
    // plain HttpExceptions, and already-formed JSON:API envelopes passed
    // through).
    { provide: APP_FILTER, useClass: JsonApiAllExceptionsFilter },
    { provide: APP_FILTER, useClass: JsonApiUnprocessableEntityExceptionFilter },
    { provide: APP_FILTER, useClass: JsonApiBadRequestExceptionFilter },
    { provide: APP_FILTER, useClass: JsonApiEntityNotFoundExceptionFilter },
    // 405-aware 404s: route-level NotFoundExceptions where the path exists
    // under other methods become 405 + Allow (RFC 9110) — Nest has no native
    // 405 handling.
    { provide: APP_FILTER, useClass: JsonApiNotFoundExceptionFilter },
  ],
})
export class JsonApiModule {}
