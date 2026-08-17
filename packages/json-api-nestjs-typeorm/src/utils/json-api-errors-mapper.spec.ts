import { HttpStatus } from '@nestjs/common';
import { ValidationError } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { mapToJsonApiErrors } from './json-api-errors-mapper.js';

const buildValidationError = (overrides: Partial<ValidationError>): ValidationError => {
  const error = new ValidationError();

  error.property = '';

  error.value = undefined;

  Object.assign(error, overrides);

  return error;
};

describe('mapToJsonApiErrors', () => {
  it('maps a flat body error to a JSON Pointer source', () => {
    const errors: ValidationError[] = [
      buildValidationError({
        property: 'data',
        children: [
          buildValidationError({
            property: 'attributes',
            children: [
              buildValidationError({
                property: 'email',
                constraints: { isEmail: 'email must be an email' },
                value: 'not-an-email',
              }),
            ],
          }),
        ],
      }),
    ];

    const result = mapToJsonApiErrors(errors, 'body');

    expect(result).toEqual([
      {
        status: String(HttpStatus.UNPROCESSABLE_ENTITY),
        code: 'isEmail',
        title: 'Validation failed',
        detail: 'email must be an email',
        source: { pointer: '/data/attributes/email' },
        meta: { value: 'not-an-email' },
      },
    ]);
  });

  it('emits a plain JSON Pointer for a raw body', () => {
    const errors: ValidationError[] = [
      buildValidationError({
        property: 'credentials',
        children: [
          buildValidationError({
            property: 'password',
            constraints: { isNotEmpty: 'password should not be empty' },
            value: '',
          }),
        ],
      }),
    ];

    const result = mapToJsonApiErrors(errors, 'body', HttpStatus.UNPROCESSABLE_ENTITY, { rawBody: true });

    expect(result[0].source).toEqual({ pointer: '/credentials/password' });
  });

  it('uses a parameter source for query errors', () => {
    const errors = [
      buildValidationError({
        property: 'page',
        children: [
          buildValidationError({
            property: 'number',
            constraints: { min: 'number must be >= 1' },
            value: 0,
          }),
        ],
      }),
    ];

    const result = mapToJsonApiErrors(errors, 'query');

    expect(result[0].source).toEqual({ parameter: 'page.number' });
  });

  it('uses a header source for header errors', () => {
    const errors = [
      buildValidationError({
        property: 'Accept',
        constraints: { includesJsonApiMediaType: "'Accept' must include 'application/vnd.api+json'" },
        value: 'application/json',
      }),
    ];

    const result = mapToJsonApiErrors(errors, 'headers', HttpStatus.UNSUPPORTED_MEDIA_TYPE);

    expect(result[0]).toMatchObject({
      status: '415',
      code: 'includesJsonApiMediaType',
      source: { header: 'accept' },
    });
  });

  it('returns a generic envelope when no constraints are emitted', () => {
    const result = mapToJsonApiErrors([], 'body');

    expect(result).toEqual([
      {
        status: String(HttpStatus.UNPROCESSABLE_ENTITY),
        title: 'Validation failed',
        detail: 'Request validation failed.',
      },
    ]);
  });
});
