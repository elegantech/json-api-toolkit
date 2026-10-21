import { HttpStatus } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { JsonApiHttpException } from './json-api-http.exception.js';

describe('JsonApiHttpException', () => {
  it('keeps the error handed over as options.cause out of the body', () => {
    const cause = new Error('upstream exploded');

    const exception = new JsonApiHttpException(
      { status: '502', code: 'sample/UNAVAILABLE_UPSTREAM', detail: 'Try later.' },
      HttpStatus.BAD_GATEWAY,
      { cause }
    );

    expect(exception.cause).toBe(cause);

    expect(exception.getStatus()).toBe(HttpStatus.BAD_GATEWAY);

    expect(exception.getResponse()).toEqual({
      errors: [{ status: '502', code: 'sample/UNAVAILABLE_UPSTREAM', title: 'Bad Gateway', detail: 'Try later.' }],
    });
  });
});
