import { HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';

import { JSON_API_MEDIA_TYPE } from '../constants.js';
import { Produces } from '../decorators/produces.decorator.js';
import { buildHttpContext } from '../test-support/http-context.js';
import { ProducesGuard } from './produces.guard.js';

@Produces('application/json')
class DocumentController {
  getDocument(): object {
    return {};
  }
}

class PlainController {
  getDocument(): object {
    return {};
  }
}

const thrownBy = (callback: () => unknown): unknown => {
  try {
    callback();
  } catch (error) {
    return error;
  }

  return undefined;
};

describe('ProducesGuard', () => {
  const guard = new ProducesGuard(new Reflector());

  it.each([
    undefined,
    '*/*',
    'application/json',
    `${JSON_API_MEDIA_TYPE}, application/json`,
    `${JSON_API_MEDIA_TYPE}, */*;q=0.1`,
  ])('admits Accept %s', (accept) => {
    const { context } = buildHttpContext(
      { headers: accept === undefined ? {} : { accept } },
      DocumentController,
      DocumentController.prototype.getDocument
    );

    expect(guard.canActivate(context)).toBe(true);
  });

  it('admits any Accept on a route without @Produces()', () => {
    const { context } = buildHttpContext(
      { headers: { accept: 'application/xml' } },
      PlainController,
      PlainController.prototype.getDocument
    );

    expect(guard.canActivate(context)).toBe(true);
  });

  it.each([JSON_API_MEDIA_TYPE, 'application/xml', 'application/json;q=0'])(
    'refuses Accept %s with a 406 JSON:API errors document',
    (accept) => {
      const { context } = buildHttpContext(
        { headers: { accept } },
        DocumentController,
        DocumentController.prototype.getDocument
      );

      const error = thrownBy(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(HttpException);

      expect((error as HttpException).getStatus()).toBe(406);

      expect((error as HttpException).getResponse()).toEqual({
        errors: [
          {
            status: '406',
            code: 'NotAcceptable',
            title: 'Not Acceptable',
            detail: "This endpoint only produces 'application/json'.",
            source: { header: 'accept' },
          },
        ],
      });
    }
  );
});
