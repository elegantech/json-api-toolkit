import { HttpException, type HttpExceptionOptions, HttpStatus } from '@nestjs/common';
import { STATUS_CODES } from 'node:http';

import type { IJsonApiError, IJsonApiErrorsResponse } from '@elegantech/json-api-core';

const MIN_HTTP_STATUS = 100;

const MAX_HTTP_STATUS = 599;

const isHttpStatus = (value: number): boolean =>
  Number.isInteger(value) && value >= MIN_HTTP_STATUS && value <= MAX_HTTP_STATUS;

/**
 * Canonical HTTP reason phrase for a status (e.g. `401` → `Unauthorized`); falls back to `Error`.
 */
const titleForStatus = (status: number): string => STATUS_CODES[status] ?? 'Error';

/**
 * Derive the transport status from the first error's `status` member; fall back to 500.
 */
const deriveHttpStatus = (errors: IJsonApiError[]): number => {
  const candidate = Number(errors[0]?.status);

  return isHttpStatus(candidate) ? candidate : HttpStatus.INTERNAL_SERVER_ERROR;
};

/**
 * An `HttpException` whose response body is already a JSON:API error envelope (`{ errors: [...] }`). The global
 * `JsonApiAllExceptionsFilter` recognises that shape and emits it verbatim (with the JSON:API media type) — so this is
 * the canonical way to raise a JSON:API error from anywhere (guards, pipes, services). The transport status defaults to
 * the first error's `status` (pass `httpStatus` to override), and each error's `title` defaults to the canonical reason
 * phrase for its status. Subclass it to fix a `status` / `code` for a specific domain error.
 *
 * `options.cause` is Nest's own error-cause hook: an exception that clamps an upstream failure to a `502` should hand
 * the original error over, so the catch-all filter's log and the error reporter still show which call failed (see
 * `formatErrorChain`). The response body never carries it.
 *
 * @since 0.1.0
 */
export class JsonApiHttpException extends HttpException {
  constructor(error: IJsonApiError | IJsonApiError[], httpStatus?: HttpStatus, options?: HttpExceptionOptions) {
    const list = Array.isArray(error) ? error : [error];

    const status = httpStatus ?? deriveHttpStatus(list);

    const errors: IJsonApiError[] = list.map((member) => ({
      title: titleForStatus(Number(member.status ?? status)),
      ...member,
    }));

    super({ errors } satisfies IJsonApiErrorsResponse, status, options);
  }
}
