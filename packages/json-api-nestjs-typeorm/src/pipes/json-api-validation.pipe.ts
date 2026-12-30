import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ValidationError } from 'class-validator';

import {
  type ArgumentMetadata,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  UnprocessableEntityException,
  ValidationPipe,
  type ValidationPipeOptions,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { IJsonApiError } from '@elegantech/json-api-core';

import { JSON_API_RAW_BODY_METADATA } from '#/constants.js';
import { isJsonApiRawBodySchema } from '#/decorators/json-api-raw-body.decorator.js';
import { JSON_API_ERROR_CODES } from '#/errors/json-api-error-codes.js';
import { buildUnsupportedQueryParameterError } from '#/errors/unsupported-query-parameter.js';
import {
  detectValidationLocation,
  mapStandardSchemaIssuesToJsonApiErrors,
  mapToJsonApiErrors,
  type ValidationLocation,
} from '#/utils/json-api-errors-mapper.js';
import { dropIgnoredMembers, isJsonApiDocument } from '#/utils/json-api-members.js';

/**
 * @since 0.1.0
 */
export interface IJsonApiValidationOptions extends ValidationPipeOptions {
  /**
   * The `status` member each JSON:API error object carries. Defaults to 422.
   *
   * **Not the response status.** A validation failure always answers HTTP 422, because the exception factory below
   * builds an `UnprocessableEntityException` regardless. Setting this to anything else therefore makes the document
   * disagree with the response it travels in — the spec defines `status` as "the HTTP status code applicable to this
   * problem". Some refusals are not validation failures, and their errors say so whatever this is: a resource object of
   * a type the endpoint does not serve is a `409`, and what the server does not let a client set is a `403` — the id of
   * a resource it creates, or a read-only field.
   */
  errorStatus?: HttpStatus;

  /**
   * Whether the handler receives what validation produced. **Defaults to `true`**: the DTO instance for a class, the
   * schema's output for a Standard Schema.
   *
   * It does **not** decide whether values are converted. Nest returns `classToPlain(entity)` whenever more than one
   * `validatorOptions` key is set — always true here — so `@Type(() => Number)` applies either way and `page[size]=10`
   * reaches a handler as the number `10` even with this off. What the default adds for a class DTO is the instance
   * itself: `instanceof` holds, and methods declared on the DTO are callable.
   *
   * Set it to `false` to receive a plain object instead.
   */
  transform?: boolean;

  /**
   * Whether a member JSON:API does not define is refused with a `422`, as `atributes` for `attributes` is. **Defaults
   * to `false`**, because [a server must ignore it](https://jsonapi.org/format/1.1/#document-structure): the request
   * goes on without it, and an update that misspells `attributes` answers `200` and changes nothing.
   *
   * Turn it on where a client is being developed, to catch such mistakes. An application does not conform to JSON:API
   * while it is on. It is about the documents this package generates; what `attributes` and `relationships` name is
   * checked either way, and the @-members are ignored either way.
   *
   * @since 0.6.0
   */
  refuseUnknownMembers?: boolean;
}

const PRIMITIVE_METATYPES = new Set<unknown>([String, Boolean, Number, Array, Object]);

/**
 * The code class-validator gives to a member the class does not declare.
 */
const WHITELIST_CODE = 'whitelistValidation';

/**
 * A query parameter the class does not declare is one the endpoint does not support, which JSON:API answers with a
 * `400`: an unknown one, or one of its own that is out of place, such as `sort` for a single resource. The others stay
 * as they are: a parameter the endpoint reads, with a value that is wrong.
 */
const refuseUnsupportedParameters = (errors: IJsonApiError[]): IJsonApiError[] =>
  errors.map((error) =>
    error.code === WHITELIST_CODE && error.source !== undefined && 'parameter' in error.source
      ? buildUnsupportedQueryParameterError(error.source.parameter)
      : error
  );

/**
 * The answer to a document with `errors`, whose constraints may have given them a status other than the validation one.
 *
 * A document meant for another endpoint is a conflict and nothing else: whatever more it gets wrong was judged against
 * a resource it does not describe. Otherwise every error is answered, with the status they share or, when they have
 * several, [the one that applies to all](https://jsonapi.org/format/1.1/#errors-processing): `400`.
 */
const buildException = (errors: IJsonApiError[]): HttpException => {
  const conflicts = errors.filter((error) => error.status === String(HttpStatus.CONFLICT));

  if (conflicts.length > 0) {
    return new HttpException({ errors: conflicts }, HttpStatus.CONFLICT);
  }

  const forbidden = errors.filter((error) => error.status === String(HttpStatus.FORBIDDEN));

  // By its code and not by its status, which `errorStatus` can make every error of a validation carry.
  const unsupported = errors.filter((error) => error.code === JSON_API_ERROR_CODES.UNSUPPORTED_QUERY_PARAMETER);

  if (forbidden.length === 0 && unsupported.length === 0) {
    return new UnprocessableEntityException({ errors });
  }

  return new HttpException(
    { errors },
    forbidden.length === errors.length ? HttpStatus.FORBIDDEN : HttpStatus.BAD_REQUEST
  );
};

/**
 * `ArgumentMetadata.schema` is NestJS 12 only: `@Body({ schema })` and its siblings attach a Standard Schema to the
 * parameter metadata. Read structurally so the package still type-checks against the NestJS 11 typings, where the
 * member does not exist — under 11 it is simply never there and every caller falls through to the class branch.
 */
const getStandardSchema = (metadata: ArgumentMetadata): StandardSchemaV1 | undefined =>
  (metadata as { schema?: StandardSchemaV1 }).schema;

/**
 * @since 0.1.0
 */
@Injectable()
export class JsonApiValidationPipe extends ValidationPipe {
  private readonly jsonApiStatus: HttpStatus;

  private readonly baseOptions: ValidationPipeOptions;

  private readonly transformStandardSchemaOutput: boolean;

  /**
   * See {@link IJsonApiValidationOptions.refuseUnknownMembers}.
   *
   * @since 0.6.0
   */
  readonly refusesUnknownMembers: boolean;

  // Stateless; instantiated locally because the pipe is also `new`-ed at the
  // param level (no DI), so it cannot rely on an injected Reflector.
  private readonly reflector = new Reflector();

  // `@Optional()` mirrors what Nest's own `ValidationPipe` declares on the same
  // parameter. The options object is a plain value, not a provider, and
  // `emitDecoratorMetadata` degrades it to `Object`; declaring a constructor in the
  // subclass replaces the base class's parameter metadata, optional markers
  // included, so `{ provide: APP_PIPE, useClass: JsonApiValidationPipe }` would
  // otherwise fail to resolve argument 0 under NestJS 12.
  constructor(@Optional() options: IJsonApiValidationOptions = {}) {
    const { errorStatus, refuseUnknownMembers, ...validationPipeOptions } = options;

    const merged: ValidationPipeOptions = {
      whitelist: true,
      // A member the document does not declare is refused, not dropped: a write
      // that silently ignores half the body answers `200` and reads as saved.
      // What the spec allows but this layer ignores (`meta`, `links`, `jsonapi`)
      // is declared per object — see `allowJsonApiMembers` —, and what the spec
      // does not define is dropped first — see `dropIgnoredMembers`.
      forbidNonWhitelisted: true,
      forbidUnknownValues: false,
      validationError: { target: false, value: true },
      stopAtFirstError: false,
      // The handler receives the DTO itself, so `instanceof` holds and any method
      // declared on it is callable. See `IJsonApiValidationOptions.transform` for
      // what this does and does not decide.
      transform: true,
      // Never consulted in practice — the delegate below always builds the
      // exception through its own `exceptionFactory`. Kept aligned with what
      // that factory answers so the two cannot be read as disagreeing.
      errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      ...validationPipeOptions,
    };

    super(merged);

    this.jsonApiStatus = errorStatus ?? HttpStatus.UNPROCESSABLE_ENTITY;

    this.baseOptions = merged;

    this.refusesUnknownMembers = refuseUnknownMembers ?? false;

    // Both branches default to handing the handler what validation produced:
    // the DTO instance for a class, the schema's output for a Standard Schema.
    // An explicit `transform` in the options governs both.
    this.transformStandardSchemaOutput = options.transform ?? true;
  }

  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const where = detectValidationLocation(metadata, value);

    const schema = getStandardSchema(metadata);

    if (schema) {
      return this.transformWithStandardSchema(value, schema, where);
    }

    const shouldValidate = metadata.metatype !== undefined && !PRIMITIVE_METATYPES.has(metadata.metatype);

    if (!shouldValidate) {
      return super.transform(value, metadata);
    }

    const isDocument = isJsonApiDocument(metadata.metatype);

    // Every member of a generated document is declared where the request has it,
    // so its path is already the pointer, as in a raw body.
    const rawBody = this.isRawBodyMetatype(metadata) || isDocument;

    const delegate = new ValidationPipe({
      ...this.baseOptions,
      exceptionFactory: (validationErrors: ValidationError[] = []): HttpException => {
        const errors = mapToJsonApiErrors(validationErrors, where, this.jsonApiStatus, { rawBody });

        return buildException(where === 'query' ? refuseUnsupportedParameters(errors) : errors);
      },
    });

    const body = isDocument
      ? dropIgnoredMembers(value, metadata.metatype, { keepUnknown: this.shouldRefuseUnknownMembers() })
      : value;

    return delegate.transform(body, metadata);
  }

  protected shouldRefuseUnknownMembers(): boolean {
    return this.refusesUnknownMembers;
  }

  /**
   * The DTO class carries its own pointer contract via `@JsonApiRawBody()`; a pipe only ever sees the `metatype`, never
   * the route handler, so this is the single signal available to both the global pipe and any param-level one.
   */
  private isRawBodyMetatype(metadata: ArgumentMetadata): boolean {
    if (metadata.metatype === undefined) {
      return false;
    }

    return this.reflector.get<boolean>(JSON_API_RAW_BODY_METADATA, metadata.metatype) === true;
  }

  /**
   * Validates against a Standard Schema (Zod, Valibot, ArkType, …) attached to the parameter, and reports failures
   * through the same JSON:API envelope the class-validator branch emits.
   *
   * Nothing here reads `design:*` metadata, so this branch behaves identically whether the consuming application
   * compiles with `tsc` or SWC, and whether or not it enables the `@nestjs/swagger` CLI plugin.
   */
  private async transformWithStandardSchema(
    value: unknown,
    schema: StandardSchemaV1,
    where: ValidationLocation
  ): Promise<unknown> {
    const result = await schema['~standard'].validate(value);

    if (result.issues) {
      const errors = mapStandardSchemaIssuesToJsonApiErrors(result.issues, where, this.jsonApiStatus, {
        rawBody: isJsonApiRawBodySchema(schema),
        value,
      });

      throw new UnprocessableEntityException({ errors });
    }

    return this.transformStandardSchemaOutput ? result.value : value;
  }
}
