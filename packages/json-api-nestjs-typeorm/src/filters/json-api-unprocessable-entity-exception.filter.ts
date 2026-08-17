import type { Response } from 'express';

import { type ArgumentsHost, Catch, type ExceptionFilter, UnprocessableEntityException } from '@nestjs/common';

import { JSON_API_MEDIA_TYPE } from '#/constants.js';

@Catch(UnprocessableEntityException)
export class JsonApiUnprocessableEntityExceptionFilter implements ExceptionFilter<UnprocessableEntityException> {
  catch(exception: UnprocessableEntityException, host: ArgumentsHost): void {
    const context = host.switchToHttp();

    const response = context.getResponse<Response>();

    const status = exception.getStatus();

    const exceptionResponse = exception.getResponse();

    const payload =
      typeof exceptionResponse === 'object' && exceptionResponse !== null
        ? exceptionResponse
        : { errors: [{ status: String(status), title: 'Unprocessable entity', detail: String(exceptionResponse) }] };

    response.setHeader('content-type', JSON_API_MEDIA_TYPE);

    response.status(status).json(payload);
  }
}
