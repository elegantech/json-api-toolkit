import type { IncomingMessage } from 'node:http';

import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type ValidationError,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { IsDefined, IsOptional, validateOrReject } from 'class-validator';

import { JSON_API_MEDIA_TYPE } from '#/constants.js';
import { type IJsonApiModuleOptions, JSON_API_MODULE_OPTIONS } from '#/json-api-module-options.js';
import { mapToJsonApiErrors } from '#/utils/json-api-errors-mapper.js';
import {
  includesJsonApiMediaType,
  IncludesJsonApiMediaType,
} from '#/validators/includes-json-api-media-type.decorator.js';

import { readProducedMediaType } from './produces.guard.js';

const VALIDATION_OPTIONS = {
  whitelist: true,
  forbidNonWhitelisted: false,
  validationError: { target: false, value: true },
  always: true,
};

/**
 * The request as this guard reads it: Node's own, plus the `body` the adapter's body parser leaves on it.
 */
type JsonApiRequest = IncomingMessage & { body?: unknown };

/**
 * Written for whoever reads the server log: the client sent a valid request, the application lacks a parser.
 */
const UNPARSED_BODY_MESSAGE =
  `A request body sent as ${JSON_API_MEDIA_TYPE} reached JsonApiIncomingHeadersGuard unparsed: no body parser handles ` +
  `that media type. Register one when bootstrapping the application, e.g. ` +
  `app.useBodyParser('json', { type: ['application/json', '${JSON_API_MEDIA_TYPE}'] }).`;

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

/**
 * Enforces JSON:API content negotiation on every route under `@JsonApiController`:
 *
 * - An `Accept` that does not name `application/vnd.api+json` answers `406` — it describes what the client can receive.
 * - A body whose `Content-Type` is not `application/vnd.api+json` answers `415` — it describes what the client sent.
 * - Both at once answer `400` with both errors, the most generally applicable code, as JSON:API asks for several 4xx.
 *
 * Strict by default; the `negotiation` options of `JsonApiModule.forRoot()` relax the `Accept` side. A route that
 * declares another media type with `@Produces()` is not a JSON:API endpoint, and this guard lets it through.
 *
 * A JSON:API body that reaches it unparsed throws a plain `Error` naming the missing parser, which the global filter
 * answers as a `500` and logs: the application is misconfigured, the request is not malformed. Left to validation, the
 * missing document would answer `422` and blame the client.
 */
@Injectable()
export class JsonApiIncomingHeadersGuard implements CanActivate {
  // No `@Optional()` on the options: an application that did not import `JsonApiModule` must fail at bootstrap, not
  // negotiate with defaults it never chose.
  constructor(
    @Inject(JSON_API_MODULE_OPTIONS) private readonly options: IJsonApiModuleOptions,
    @Inject(Reflector) private readonly reflector: Reflector
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const producedMediaType = readProducedMediaType(this.reflector, context);

    if (producedMediaType !== undefined && !includesJsonApiMediaType(producedMediaType)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<JsonApiRequest>();

    this.relaxAccept(request);

    const headers = plainToInstance(JsonApiIncomingHeadersDto, request.headers);

    const hasBody = JsonApiIncomingHeadersGuard.hasRequestBody(request);

    try {
      await validateOrReject(headers, {
        ...VALIDATION_OPTIONS,
        groups: [request.method ?? '', hasBody ? 'WITH_BODY' : 'NO_BODY'],
      });
    } catch (error) {
      if (!Array.isArray(error)) {
        throw error;
      }

      const validationErrors = error as ValidationError[];

      const acceptErrors = validationErrors.filter(({ property }) => property === 'accept');

      const contentTypeErrors = validationErrors.filter(({ property }) => property !== 'accept');

      // Mapped one side at a time, and only when that side failed: `mapToJsonApiErrors` makes up a generic error when
      // it is handed an empty list.
      const errors = [
        ...(contentTypeErrors.length > 0
          ? mapToJsonApiErrors(contentTypeErrors, 'headers', HttpStatus.UNSUPPORTED_MEDIA_TYPE)
          : []),
        ...(acceptErrors.length > 0 ? mapToJsonApiErrors(acceptErrors, 'headers', HttpStatus.NOT_ACCEPTABLE) : []),
      ].map((jsonApiError) => {
        if (!jsonApiError.links?.about && jsonApiError.code === 'includesJsonApiMediaType') {
          jsonApiError.links = { about: 'https://jsonapi.org/format/1.1/#jsonapi-media-type' };
        }

        return jsonApiError;
      });

      const status =
        acceptErrors.length === 0
          ? HttpStatus.UNSUPPORTED_MEDIA_TYPE
          : contentTypeErrors.length === 0
            ? HttpStatus.NOT_ACCEPTABLE
            : HttpStatus.BAD_REQUEST;

      throw new HttpException({ errors }, status);
    }

    // Body parsers leave `body` undefined when none of them handles the request's media type.
    if (hasBody && request.body === undefined && includesJsonApiMediaType(request.headers['content-type'] ?? '')) {
      throw new Error(UNPARSED_BODY_MESSAGE);
    }

    return true;
  }

  /**
   * Reads the request's `Accept` as the JSON:API media type where the application opted into it (see
   * `IJsonApiNegotiationOptions`). Rewriting it on the request is what lets the validation above pass and the global
   * interceptor serialize the response as JSON:API.
   */
  private relaxAccept(request: IncomingMessage): void {
    const { noPreferenceAsJsonApi = false, plainJsonAsJsonApi = false } = this.options.negotiation ?? {};

    const accept = request.headers.accept?.trim().toLowerCase();

    const noPreference = accept === undefined || accept === '' || accept === '*/*';

    const plainJson = accept === 'application/json';

    if ((noPreference && noPreferenceAsJsonApi) || (plainJson && plainJsonAsJsonApi)) {
      request.headers.accept = JSON_API_MEDIA_TYPE;
    }
  }

  private static hasRequestBody(request: JsonApiRequest): boolean {
    const contentLength = request.headers['content-length'];

    const hasContentLength = typeof contentLength === 'string' && Number.parseInt(contentLength, 10) > 0;

    const hasTransferEncoding = typeof request.headers['transfer-encoding'] === 'string';

    if (hasContentLength || hasTransferEncoding) {
      return true;
    }

    const { body } = request;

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
