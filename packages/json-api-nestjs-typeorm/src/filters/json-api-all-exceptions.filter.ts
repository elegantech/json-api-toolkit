import type { Response } from 'express';

import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Optional,
} from '@nestjs/common';

import type { IJsonApiError, IJsonApiErrorsResponse } from '@elegantech/json-api-core';

import { JSON_API_MEDIA_TYPE } from '#/constants.js';
import { formatErrorChain } from '#/errors/error-chain.js';
import {
  type IJsonApiServerErrorReporter,
  JSON_API_SERVER_ERROR_REPORTER,
} from '#/errors/json-api-server-error-reporter.js';

// Sibling import stays relative: `#/*` resolves to the package's `dist`, so the
// alias would load a SECOND copy of this module (the very duplication the
// fallback below exists to survive).
import { buildEntityNotFoundError, isEntityNotFoundError } from './json-api-entity-not-found-exception.filter.js';

/**
 * HTTP statuses at or above this are server errors — logged at error level with their cause chain.
 */
const SERVER_ERROR_STATUS = 500;

/**
 * Narrows an arbitrary `HttpException` body to an already-formed JSON:API error envelope.
 */
const isJsonApiErrorsResponse = (body: unknown): body is IJsonApiErrorsResponse => {
  if (typeof body !== 'object' || body === null || !('errors' in body)) {
    return false;
  }

  return Array.isArray(body.errors);
};

/**
 * The machine-readable identifier of a plain `HttpException` body, if it carries one.
 *
 * NestJS 12 added `errorCode` to `HttpExceptionOptions` and serializes it into the body, so `new
 * BadRequestException('Password is too weak', { errorCode: 'WEAK_PASSWORD' })` means exactly what JSON:API's `code`
 * member is for — "an application-specific error code, expressed as a string value". Reading it here is what keeps that
 * feature working through this filter instead of being dropped on the way out.
 */
const errorCodeFromBody = (body: unknown): string | undefined => {
  if (typeof body !== 'object' || body === null || !('errorCode' in body)) {
    return undefined;
  }

  return typeof body.errorCode === 'string' ? body.errorCode : undefined;
};

/**
 * Best-effort human message from a plain `HttpException` body (`string` or `{ message }`).
 */
const messageFromBody = (body: unknown): string | undefined => {
  if (typeof body === 'string') {
    return body;
  }

  if (typeof body !== 'object' || body === null || !('message' in body)) {
    return undefined;
  }

  const { message } = body;

  if (typeof message === 'string') {
    return message;
  }

  if (Array.isArray(message)) {
    return message.find((item): item is string => typeof item === 'string');
  }

  return undefined;
};

/**
 * Catch-all filter that guarantees every unhandled error leaves the API as a JSON:API error envelope. Registered AFTER
 * the type-specific filters (`BadRequest`, `UnprocessableEntity`, `EntityNotFound`) so those keep their richer
 * envelopes; this one covers everything else:
 *
 * - `HttpException`s whose body is already a JSON:API envelope (e.g. the incoming-headers guard's 415, or any guard
 *   throwing `JsonApiHttpException`) pass through unchanged.
 * - Other `HttpException`s (401/403/404/…) are wrapped using their status.
 * - A TypeORM `EntityNotFoundError` that reached here **because its class object is not the one
 *   `@Catch(EntityNotFoundError)` was bound to** (two copies of `typeorm` in the runtime tree) still answers `404`,
 *   recognised structurally. Without this net a duplicated dependency turns every missing resource into a `500` —
 *   invisible to CI, which resolves a single instance.
 * - Non-HTTP errors become a 500 envelope with no internal detail leaked.
 *
 * 5xx are logged at error level with their whole cause chain ({@link formatErrorChain}) and handed to the optional
 * {@link JSON_API_SERVER_ERROR_REPORTER}; 4xx are left to the application's access log. Uses the `@nestjs/common`
 * `Logger`, which routes through whatever logger the app wires via `app.useLogger` — so this package gains no
 * logging-framework dependency, and no error-tracking one either.
 */
@Catch()
export class JsonApiAllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(JsonApiAllExceptionsFilter.name);

  // `@Inject` is explicit because the parameter is optional and its type is an interface: there is no class for
  // `design:paramtypes` to carry, so the token is the only thing Nest can resolve this by.
  constructor(
    @Optional() @Inject(JSON_API_SERVER_ERROR_REPORTER) private readonly reporter?: IJsonApiServerErrorReporter
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (isEntityNotFoundError(exception)) {
      response.setHeader('content-type', JSON_API_MEDIA_TYPE);

      response.status(HttpStatus.NOT_FOUND).json({ errors: [buildEntityNotFoundError(exception)] });

      return;
    }

    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status >= SERVER_ERROR_STATUS) {
      // Always text, never the object: a logger's error serializer (pino's `err`) copies every enumerable property,
      // and a `QueryFailedError` carries the statement's `parameters`, an HTTP client error the request it sent (body
      // and bearer).
      this.logger.error(`Unhandled ${String(status)} error`, formatErrorChain(exception));

      this.reporter?.report(exception, status, host);
    }

    response.setHeader('content-type', JSON_API_MEDIA_TYPE);

    response.status(status).json(this.toEnvelope(exception, status));
  }

  private toEnvelope(exception: unknown, status: number): IJsonApiErrorsResponse {
    if (exception instanceof HttpException) {
      const body = exception.getResponse();

      if (isJsonApiErrorsResponse(body)) {
        return body;
      }

      const code = errorCodeFromBody(body);

      const error: IJsonApiError = {
        status: String(status),
        ...(code ? { code } : {}),
        title: exception.name,
        detail: messageFromBody(body) ?? exception.message,
      };

      return { errors: [error] };
    }

    return {
      errors: [
        {
          status: String(HttpStatus.INTERNAL_SERVER_ERROR),
          code: 'InternalServerError',
          title: 'Internal Server Error',
          detail: 'An unexpected error occurred.',
        },
      ],
    };
  }
}
