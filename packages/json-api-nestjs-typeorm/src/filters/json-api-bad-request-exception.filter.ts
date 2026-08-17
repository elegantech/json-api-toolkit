import type { Response } from 'express';

import { type ArgumentsHost, BadRequestException, Catch, type ExceptionFilter, HttpStatus } from '@nestjs/common';

import type { IJsonApiError } from '@elegantech/json-api-core';

import { JSON_API_MEDIA_TYPE } from '#/constants.js';

interface IBadRequestExceptionResponse {
  message?: string | string[];
}

/**
 * The per-field messages class-validator puts in the response — always an **array**, one entry per failed constraint.
 *
 * A plain string message is something else entirely: a domain refusal thrown as `new BadRequestException('…')` (e.g.
 * `CrudServiceBase` rejecting a soft delete on a resource that has no `deleted_at`). Those name no field, so they must
 * not be dressed up as attribute errors — see {@link extractDetail}.
 */
const extractFieldMessages = (response: unknown): string[] => {
  if (response === null || typeof response !== 'object') {
    return [];
  }

  const message = (response as IBadRequestExceptionResponse).message;

  return Array.isArray(message) ? message.filter((item): item is string => typeof item === 'string') : [];
};

/**
 * The message of a non-field `BadRequestException`, so the refusal's own wording survives into `detail`.
 */
const extractDetail = (response: unknown): string => {
  if (typeof response === 'string') {
    return response;
  }

  if (response !== null && typeof response === 'object') {
    const { message } = response as IBadRequestExceptionResponse;

    if (typeof message === 'string') {
      return message;
    }
  }

  return 'Invalid request.';
};

const fieldFromMessage = (message: string): string => {
  const cleaned = message.replace('.property ', '.');

  const match = /^(.*?)\s/.exec(cleaned);

  const field = match?.[1] ?? 'unknown';

  return field.replaceAll('.', '/');
};

@Catch(BadRequestException)
export class JsonApiBadRequestExceptionFilter implements ExceptionFilter<BadRequestException> {
  catch(exception: BadRequestException, host: ArgumentsHost): void {
    const context = host.switchToHttp();

    const response = context.getResponse<Response>();

    const status = exception.getStatus();

    const body: unknown = exception.getResponse();

    const fieldMessages = extractFieldMessages(body);

    const errors: IJsonApiError[] =
      fieldMessages.length > 0
        ? fieldMessages.map((message) => ({
            status: String(HttpStatus.UNPROCESSABLE_ENTITY),
            source: { pointer: `/${fieldFromMessage(message)}` },
            title: 'Invalid Attribute',
            detail: message,
          }))
        : [
            {
              // The thrown status, not a hardcoded one: the error object's `status`
              // must agree with the HTTP status of the response carrying it.
              status: String(status),
              title: 'Bad Request',
              detail: extractDetail(body),
            },
          ];

    response.setHeader('content-type', JSON_API_MEDIA_TYPE);

    response.status(status).json({ errors });
  }
}
