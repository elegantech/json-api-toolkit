import type { Request, Response } from 'express';

import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  type ValidationError,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { IsDefined, IsOptional, validateOrReject } from 'class-validator';

import { JSON_API_MEDIA_TYPE } from '#/constants.js';
import { mapToJsonApiErrors } from '#/utils/json-api-errors-mapper.js';
import { IncludesJsonApiMediaType } from '#/validators/includes-json-api-media-type.decorator.js';

const VALIDATION_OPTIONS = {
  whitelist: true,
  forbidNonWhitelisted: false,
  validationError: { target: false, value: true },
  always: true,
};

export class JsonApiIncomingHeadersDto {
  @IncludesJsonApiMediaType({ groups: ['WITH_BODY'] })
  @IsOptional({
    groups: ['GET', 'DELETE', 'NO_BODY'],
  })
  'content-type'?: string;

  @IsDefined()
  @IncludesJsonApiMediaType()
  accept?: string;
}

@Injectable()
export class JsonApiIncomingHeadersGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    JsonApiIncomingHeadersGuard.defaultAcceptToJsonApi(request);

    const headers = plainToInstance(JsonApiIncomingHeadersDto, request.headers);

    const hasBody = JsonApiIncomingHeadersGuard.hasRequestBody(request);

    try {
      await validateOrReject(headers, {
        ...VALIDATION_OPTIONS,
        groups: [request.method, hasBody ? 'WITH_BODY' : 'NO_BODY'],
      });
    } catch (error) {
      if (!Array.isArray(error)) {
        throw error;
      }

      const errors = mapToJsonApiErrors(error as ValidationError[], 'headers', HttpStatus.UNSUPPORTED_MEDIA_TYPE).map(
        (jsonApiError) => {
          if (!jsonApiError.links?.about && jsonApiError.code === 'includesJsonApiMediaType') {
            jsonApiError.links = { about: 'https://jsonapi.org/format/1.1/#jsonapi-media-type' };
          }

          return jsonApiError;
        }
      );

      const response = context.switchToHttp().getResponse<Response>();

      response.setHeader('content-type', JSON_API_MEDIA_TYPE);

      throw new HttpException({ errors }, HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    }

    return true;
  }

  /**
   * For now, default the Accept header to JSON:API when the client doesn't ask for anything specific — missing, empty,
   * or the catch-all wildcard. Rewriting it on the request makes this guard pass and the global interceptor serialise
   * the response as JSON:API.
   *
   * TEMPORARY: a plain `application/json` Accept is also coerced to JSON:API so generic-JSON clients (and the Scalar
   * docs UI) don't get a 415. Drop the `plainJson` branch to restore strict negotiation.
   */
  private static defaultAcceptToJsonApi(request: Request): void {
    const accept = request.headers.accept?.trim().toLowerCase();

    const noPreference = accept === undefined || accept === '' || accept === '*/*';

    const plainJson = accept === 'application/json';

    if (noPreference || plainJson) {
      request.headers.accept = JSON_API_MEDIA_TYPE;
    }
  }

  private static hasRequestBody(request: Request): boolean {
    const contentLength = request.headers['content-length'];

    const hasContentLength = typeof contentLength === 'string' && Number.parseInt(contentLength, 10) > 0;

    const hasTransferEncoding = typeof request.headers['transfer-encoding'] === 'string';

    if (hasContentLength || hasTransferEncoding) {
      return true;
    }

    const body: unknown = request.body;

    if (body === undefined || body === null) {
      return false;
    }

    if (Array.isArray(body)) {
      return body.length > 0;
    }

    if (typeof body === 'object') {
      return Object.keys(body).length > 0;
    }

    return true;
  }
}
