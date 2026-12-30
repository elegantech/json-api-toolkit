import type { OpenAPIObject } from '@nestjs/swagger';

import { DEFAULT_PAGE_SIZE } from '#/constants.js';

/**
 * Component schema name for the JSON:API `page[number]` query parameter.
 *
 * @since 0.1.0
 */
export const JSON_API_PAGE_NUMBER_SCHEMA_NAME = 'JsonApiPageNumber';

/**
 * Component schema name for the JSON:API `page[size]` query parameter.
 *
 * @since 0.1.0
 */
export const JSON_API_PAGE_SIZE_SCHEMA_NAME = 'JsonApiPageSize';

/**
 * Component schema name for the JSON:API errors response (`{ errors: [...] }`) emitted by the global exception filters.
 * Endpoints reference it for their error responses via {@link jsonApiErrorsResponseReference}. (Component names follow
 * the no-`I`-prefix convention used by the other registered schemas, e.g. `JsonApiPageNumber`; the matching TS type is
 * `IJsonApiErrorsResponse`.)
 *
 * @since 0.1.0
 */
export const JSON_API_ERRORS_RESPONSE_SCHEMA_NAME = 'JsonApiErrorsResponse';

/**
 * OpenAPI `$ref` to the shared {@link JSON_API_ERRORS_RESPONSE_SCHEMA_NAME} component.
 *
 * @since 0.1.0
 */
export const jsonApiErrorsResponseReference = (): { $ref: string } => ({
  $ref: `#/components/schemas/${JSON_API_ERRORS_RESPONSE_SCHEMA_NAME}`,
});

/**
 * Registers the reusable JSON:API component schemas (pagination parameters + the error envelope) into an OpenAPI
 * document. Call once, right after `SwaggerModule.createDocument`, so endpoints can `$ref` the shared shapes instead of
 * inlining them.
 *
 * @since 0.1.0
 */
export const registerJsonApiSchemas = (document: OpenAPIObject): void => {
  document.components ??= {};

  document.components.schemas ??= {};

  document.components.schemas[JSON_API_PAGE_NUMBER_SCHEMA_NAME] = {
    type: 'integer',
    minimum: 1,
    default: 1,
  };

  document.components.schemas[JSON_API_PAGE_SIZE_SCHEMA_NAME] = {
    type: 'integer',
    minimum: 1,
    default: DEFAULT_PAGE_SIZE,
  };

  document.components.schemas[JSON_API_ERRORS_RESPONSE_SCHEMA_NAME] = {
    type: 'object',
    required: ['errors'],
    properties: {
      errors: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            status: { type: 'string', description: 'HTTP status code, as a string.' },
            code: { type: 'string', description: 'Application-specific, machine-readable error code.' },
            title: { type: 'string' },
            detail: { type: 'string' },
            source: {
              type: 'object',
              properties: {
                pointer: { type: 'string' },
                parameter: { type: 'string' },
                header: { type: 'string' },
              },
            },
            meta: { type: 'object', additionalProperties: true },
          },
        },
      },
    },
  };
};
