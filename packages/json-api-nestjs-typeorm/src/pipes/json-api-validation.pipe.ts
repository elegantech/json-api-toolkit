import type { ValidationError } from 'class-validator';

import {
  type ArgumentMetadata,
  HttpStatus,
  Injectable,
  UnprocessableEntityException,
  ValidationPipe,
  type ValidationPipeOptions,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { JSON_API_RAW_BODY_METADATA } from '#/constants.js';
import { detectValidationLocation, mapToJsonApiErrors } from '#/utils/json-api-errors-mapper.js';

export interface IJsonApiValidationOptions extends ValidationPipeOptions {
  /**
   * HTTP status emitted by the validation error envelope. Defaults to 422.
   */
  errorStatus?: HttpStatus;
}

const PRIMITIVE_METATYPES = new Set<unknown>([String, Boolean, Number, Array, Object]);

@Injectable()
export class JsonApiValidationPipe extends ValidationPipe {
  private readonly jsonApiStatus: HttpStatus;

  private readonly baseOptions: ValidationPipeOptions;

  // Stateless; instantiated locally because the pipe is also `new`-ed at the
  // param level (no DI), so it cannot rely on an injected Reflector.
  private readonly reflector = new Reflector();

  constructor(options: IJsonApiValidationOptions = {}) {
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
  }

  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const where = detectValidationLocation(metadata, value);

    const shouldValidate = metadata.metatype !== undefined && !PRIMITIVE_METATYPES.has(metadata.metatype);

    if (!shouldValidate) {
      return super.transform(value, metadata);
    }

    // The DTO class carries its own pointer contract via `@JsonApiRawBody()`; a
    // pipe only ever sees the `metatype`, never the route handler, so this is the
    // single signal available to both the global pipe and any param-level one.
    const rawBody =
      metadata.metatype !== undefined && this.reflector.get<boolean>(JSON_API_RAW_BODY_METADATA, metadata.metatype);

    const delegate = new ValidationPipe({
      ...this.baseOptions,
      exceptionFactory: (validationErrors: ValidationError[] = []): UnprocessableEntityException => {
        const errors = mapToJsonApiErrors(validationErrors, where, this.jsonApiStatus, { rawBody });

        return new UnprocessableEntityException({ errors });
      },
    });

    return delegate.transform(value, metadata);
  }
}
