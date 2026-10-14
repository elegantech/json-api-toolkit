// Facade parity: the error envelope types live in @elegantech/json-api-core.
export type { IJsonApiError, IJsonApiErrorSource, IJsonApiErrorsResponse } from '@elegantech/json-api-core';

export * from './error-chain.js';

export * from './json-api-error-codes.js';

export * from './json-api-http.exception.js';

export * from './json-api-server-error-reporter.js';
