import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { ValidationError } from 'class-validator';

import {
  type ArgumentMetadata,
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
   * HTTP status emitted by the validation error envelope. Defaults to 422.
   */
  errorStatus?: HttpStatus;

  /**
   * Whether the validated value replaces the request value.
   *
   * Inherited from `ValidationPipeOptions`, but the default differs per branch when it is left unset: `false` for a
   * class DTO (a JSON:API document is checked, not rebuilt) and `true` for a Standard Schema, whose output — coercions,
   * defaults, `.transform()` — is the reason to use one. Setting it explicitly governs both.
   */
  transform?: boolean;
}

const PRIMITIVE_METATYPES = new Set<unknown>([String, Boolean, Number, Array, Object]);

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
      transform: false,
      errorHttpStatusCode: HttpStatus.BAD_REQUEST,
      ...validationPipeOptions,
    };

    super(merged);

    this.jsonApiStatus = errorStatus ?? HttpStatus.UNPROCESSABLE_ENTITY;

    this.baseOptions = merged;

    // The two branches want opposite defaults. Class validation defaults to
    // `transform: false` because a JSON:API document is checked, not rebuilt.
    // Schema validation defaults to returning the schema's output, because that
    // output is the point of using a schema — coercions, defaults and
    // `.transform()` would be silently dropped otherwise. An explicit
    // `transform` in the options still governs both.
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
      exceptionFactory: (validationErrors: ValidationError[] = []): UnprocessableEntityException => {
        const errors = mapToJsonApiErrors(validationErrors, where, this.jsonApiStatus, { rawBody });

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
