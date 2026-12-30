import { type ArgumentsHost, Catch, type ExceptionFilter, UnprocessableEntityException } from '@nestjs/common';

import { replyWithErrors } from './reply-with-errors.js';

/**
 * @since 0.1.0
 */
@Catch(UnprocessableEntityException)
export class JsonApiUnprocessableEntityExceptionFilter implements ExceptionFilter<UnprocessableEntityException> {
  catch(exception: UnprocessableEntityException, host: ArgumentsHost): void {
    const status = exception.getStatus();

    const exceptionResponse = exception.getResponse();

    const payload =
      typeof exceptionResponse === 'object' && exceptionResponse !== null
        ? exceptionResponse
        : { errors: [{ status: String(status), title: 'Unprocessable entity', detail: String(exceptionResponse) }] };

    replyWithErrors(host, status, payload);
  }
}
