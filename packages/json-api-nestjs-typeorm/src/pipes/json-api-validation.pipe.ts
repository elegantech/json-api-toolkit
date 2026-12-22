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

import { JSON_API_RAW_BODY_METADATA } from '#/constants.js';
import { isJsonApiRawBodySchema } from '#/decorators/json-api-raw-body.decorator.js';
import {
  detectValidationLocation,
  mapStandardSchemaIssuesToJsonApiErrors,
  mapToJsonApiErrors,
  type ValidationLocation,
} from '#/utils/json-api-errors-mapper.js';

export interface IJsonApiValidationOptions extends ValidationPipeOptions {
  /**
   * The `status` member each JSON:API error object carries. Defaults to 422.
   *
   * **Not the response status.** A validation failure always answers HTTP 422, because the exception factory below
   * builds an `UnprocessableEntityException` regardless. Setting this to anything else therefore makes the document
   * disagree with the response it travels in — the spec defines `status` as "the HTTP status code applicable to this
   * problem". Two refusals are not validation failures, and their errors say so whatever this is: a resource object of
   * a type the endpoint does not serve answers `409`, and one that names its id in a document that creates it `403`.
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
}

const PRIMITIVE_METATYPES = new Set<unknown>([String, Boolean, Number, Array, Object]);

/**
 * The statuses a constraint may give its errors instead of the validation one, in the order they answer a request. A
 * document meant for another endpoint is answered as such: whatever else it gets wrong was judged against a resource it
 * does not describe. A request the server refuses to carry out is refused before what is wrong with it.
 */
const REFUSAL_STATUSES = [HttpStatus.CONFLICT, HttpStatus.FORBIDDEN] as const;

/**
 * `ArgumentMetadata.schema` is NestJS 12 only: `@Body({ schema })` and its siblings attach a Standard Schema to the
 * parameter metadata. Read structurally so the package still type-checks against the NestJS 11 typings, where the
 * member does not exist — under 11 it is simply never there and every caller falls through to the class branch.
 */
const getStandardSchema = (metadata: ArgumentMetadata): StandardSchemaV1 | undefined =>
  (metadata as { schema?: StandardSchemaV1 }).schema;

@Injectable()
export class JsonApiValidationPipe extends ValidationPipe {
  private readonly jsonApiStatus: HttpStatus;

  private readonly baseOptions: ValidationPipeOptions;

  private readonly transformStandardSchemaOutput: boolean;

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
    const { errorStatus, ...validationPipeOptions } = options;

    const merged: ValidationPipeOptions = {
      whitelist: true,
      // A member the document does not declare is refused, not dropped: a write
      // that silently ignores half the body answers `200` and reads as saved.
      // What the spec allows but this layer ignores (`meta`, `links`, `jsonapi`)
      // is declared per object — see `allowJsonApiMembers`.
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

    const rawBody = this.isRawBodyMetatype(metadata);

    const delegate = new ValidationPipe({
      ...this.baseOptions,
      exceptionFactory: (validationErrors: ValidationError[] = []): HttpException => {
        const errors = mapToJsonApiErrors(validationErrors, where, this.jsonApiStatus, { rawBody });

        for (const status of REFUSAL_STATUSES) {
          const refusals = errors.filter((error) => error.status === String(status));

          if (refusals.length > 0) {
            return new HttpException({ errors: refusals }, status);
          }
        }

        return new UnprocessableEntityException({ errors });
      },
    });

    return delegate.transform(value, metadata);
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
