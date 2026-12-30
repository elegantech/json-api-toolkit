import { HttpStatus } from '@nestjs/common';

import type { IJsonApiError } from '@elegantech/json-api-core';

import { JSON_API_ERROR_CODES } from './json-api-error-codes.js';

/**
 * The error for a query parameter an endpoint does not read. JSON:API asks for a `400` there, and not for the `422` of
 * a parameter the endpoint reads and whose value is wrong.
 *
 * @internal
 *
 * @see {@link https://jsonapi.org/format/1.1/#query-parameters-custom}
 */
export const buildUnsupportedQueryParameterError = (parameter: string): IJsonApiError => ({
  status: String(HttpStatus.BAD_REQUEST),
  code: JSON_API_ERROR_CODES.UNSUPPORTED_QUERY_PARAMETER,
  title: 'Unsupported query parameter',
  detail: `"${parameter}" is not a query parameter this endpoint supports.`,
  source: { parameter },
});
