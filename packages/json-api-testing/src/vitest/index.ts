/**
 * Vitest integration: importing this module registers every matcher of the package — the spec matchers
 * ({@link jsonApiMatchers}) and the toolkit-convention matchers ({@link toolkitMatchers}) — via `expect.extend`, and
 * augments Vitest's `Matchers` interface so they are fully typed. Wire it up in a setup file:
 *
 * ```ts
 * // vitest.config.ts → test.setupFiles
 * import '@elegantech/json-api-testing/vitest';
 * ```
 */

import { expect } from 'vitest';

import type { IJsonApiError } from '@elegantech/json-api-core';

import { jsonApiMatchers, type PaginationLinksExpectation, type ValidateOptions } from '../index.js';
import { toolkitMatchers, type JsonApiPaginationMetaExpectation } from '../toolkit/matchers.js';

expect.extend(jsonApiMatchers);

expect.extend(toolkitMatchers);

export { jsonApiMatchers, toolkitMatchers };

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/naming-convention, unused-imports/no-unused-vars -- an augmentation must repeat Vitest's type parameters verbatim (TS2428)
  interface Matchers<R, T> {
    /**
     * Passes when the received value is a valid top-level JSON:API document.
     */
    toBeJsonApiDocument(options?: ValidateOptions): R;

    /**
     * Passes when the received value is a valid JSON:API resource object.
     */
    toBeJsonApiResourceObject(options?: ValidateOptions): R;

    /**
     * Passes when the received value is a valid JSON:API resource identifier object.
     */
    toBeJsonApiResourceIdentifier(options?: ValidateOptions): R;

    /**
     * Passes when the received value is a JSON:API error envelope; expected partials must each match one error.
     */
    toHaveJsonApiErrors(expected?: ReadonlyArray<Partial<IJsonApiError>>): R;

    /**
     * Passes when the received header string or `headers`-bearing response carries the JSON:API media type.
     */
    toHaveJsonApiContentType(options?: ValidateOptions): R;

    /**
     * Passes when the received document has top-level pagination links matching the expectation.
     */
    toHavePaginationLinks(expected?: PaginationLinksExpectation): R;

    /**
     * Passes when the received document or meta object carries the toolkit pagination meta (a toolkit convention).
     */
    toHaveJsonApiPaginationMeta(expected?: JsonApiPaginationMetaExpectation): R;
  }
}
