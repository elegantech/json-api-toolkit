import { describe, expect, it } from 'vitest';

import { JSON_API_MEDIA_TYPE } from '../constants.js';
import { buildHttpRequest } from '../test-support/http-context.js';
import { resolveErrorMediaType } from './resolve-error-media-type.js';

describe('resolveErrorMediaType', () => {
  it.each([
    [undefined, JSON_API_MEDIA_TYPE],
    ['*/*', JSON_API_MEDIA_TYPE],
    [JSON_API_MEDIA_TYPE, JSON_API_MEDIA_TYPE],
    [`${JSON_API_MEDIA_TYPE}, application/json`, JSON_API_MEDIA_TYPE],
    ['application/json', 'application/json'],
    [`application/json, ${JSON_API_MEDIA_TYPE};q=0`, 'application/json'],
    ['application/*', JSON_API_MEDIA_TYPE],
    ['application/xml', JSON_API_MEDIA_TYPE],
    ['text/html', JSON_API_MEDIA_TYPE],
  ])('labels the error for Accept %s as %s', (accept, expected) => {
    const request = buildHttpRequest({ headers: accept === undefined ? {} : { accept } });

    expect(resolveErrorMediaType(request)).toBe(expected);
  });
});
