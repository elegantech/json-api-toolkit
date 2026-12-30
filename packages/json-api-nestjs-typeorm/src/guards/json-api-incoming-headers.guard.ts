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
import {
  findJsonApiAcceptDefect,
  findJsonApiContentTypeDefect,
  type IJsonApiError,
  type JsonApiMediaTypeDefect,
} from '@elegantech/json-api-core';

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

/**
 * The code `@IncludesJsonApiMediaType()` gives its errors, kept for the ones about how the media type is written.
 */
const MEDIA_TYPE_CODE = 'includesJsonApiMediaType';

const describeDefectDetail = (header: 'accept' | 'content-type', defect: JsonApiMediaTypeDefect): string => {
  const subject = header === 'accept' ? `Every '${JSON_API_MEDIA_TYPE}' entry of 'accept'` : `'content-type'`;

  switch (defect.reason) {
    case 'missing': {
      return `'${header}' must include '${JSON_API_MEDIA_TYPE}' media type`;
    }

    case 'several': {
      return `'${header}' must name the '${JSON_API_MEDIA_TYPE}' media type alone, and names several`;
    }

    case 'parameter': {
      return (
        `${subject} has the media type parameter '${defect.parameter}', and JSON:API allows none other than 'ext' ` +
        `and 'profile'`
      );
    }

    case 'extension': {
      return `${subject} asks for the extension '${defect.extension}', which this server does not support`;
    }
  }
};

/**
 * The error for a header that names the JSON:API media type in a way a server cannot take, shaped like the ones the
 * validation of the headers gives. Its `detail` names the parameter or the extension, which is what the client has to
 * remove.
 */
const describeDefect = (
  header: 'accept' | 'content-type',
  value: string,
  defect: JsonApiMediaTypeDefect,
  status: HttpStatus
): IJsonApiError => ({
  status: String(status),
  code: MEDIA_TYPE_CODE,
  title: 'Validation failed',
  detail: describeDefectDetail(header, defect),
  source: { header },
  links: {
    about:
      defect.reason === 'parameter'
        ? 'https://jsonapi.org/format/1.1/#media-type-parameter-rules'
        : 'https://jsonapi.org/format/1.1/#content-negotiation-servers',
  },
  meta: { value },
});

/**
 * @since 0.1.0
 */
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
 * - So does the media type with a parameter other than `ext` and `profile`, or with an extension, since none is
 *   supported: `415` in `Content-Type`, and `406` when `Accept` has no entry left without one.
 * - Both at once answer `400` with both errors, the most generally applicable code, as JSON:API asks for several 4xx.
 *
 * Strict by default; the `negotiation` options of `JsonApiModule.forRoot()` relax it one case at a time. A route that
 * declares another media type with `@Produces()` is not a JSON:API endpoint, and this guard lets it through.
 *
 * A JSON:API body that reaches it unparsed throws a plain `Error` naming the missing parser, which the global filter
 * answers as a `500` and logs: the application is misconfigured, the request is not malformed. Left to validation, the
 * missing document would answer `422` and blame the client.
 *
 * @since 0.1.0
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

    const contentTypeErrors: IJsonApiError[] = [];

    const acceptErrors: IJsonApiError[] = [];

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

      const ofAccept = validationErrors.filter(({ property }) => property === 'accept');

      const ofContentType = validationErrors.filter(({ property }) => property !== 'accept');

      // Mapped one side at a time, and only when that side failed: `mapToJsonApiErrors` makes up a generic error when
      // it is handed an empty list.
      if (ofContentType.length > 0) {
        contentTypeErrors.push(...mapToJsonApiErrors(ofContentType, 'headers', HttpStatus.UNSUPPORTED_MEDIA_TYPE));
      }

      if (ofAccept.length > 0) {
        acceptErrors.push(...mapToJsonApiErrors(ofAccept, 'headers', HttpStatus.NOT_ACCEPTABLE));
      }

      for (const jsonApiError of [...contentTypeErrors, ...acceptErrors]) {
        if (!jsonApiError.links?.about && jsonApiError.code === MEDIA_TYPE_CODE) {
          jsonApiError.links = { about: 'https://jsonapi.org/format/1.1/#jsonapi-media-type' };
        }
      }
    }

    // A header that names the media type can still write it in a way JSON:API does not allow. Each side is read only
    // when the validation above let it through, so a request gets one error for each header at most.
    const rules = { ignoreCharset: this.options.negotiation?.ignoreCharset === true };

    const contentType = request.headers['content-type'];

    if (hasBody && contentTypeErrors.length === 0 && contentType !== undefined) {
      const defect = findJsonApiContentTypeDefect(contentType, rules);

      if (defect) {
        contentTypeErrors.push(describeDefect('content-type', contentType, defect, HttpStatus.UNSUPPORTED_MEDIA_TYPE));
      }
    }

    const { accept } = request.headers;

    if (acceptErrors.length === 0 && accept !== undefined) {
      const defect = findJsonApiAcceptDefect(accept, rules);

      if (defect) {
        acceptErrors.push(describeDefect('accept', accept, defect, HttpStatus.NOT_ACCEPTABLE));
      }
    }

    if (contentTypeErrors.length > 0 || acceptErrors.length > 0) {
      const status =
        acceptErrors.length === 0
          ? HttpStatus.UNSUPPORTED_MEDIA_TYPE
          : contentTypeErrors.length === 0
            ? HttpStatus.NOT_ACCEPTABLE
            : HttpStatus.BAD_REQUEST;

      throw new HttpException({ errors: [...contentTypeErrors, ...acceptErrors] }, status);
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
