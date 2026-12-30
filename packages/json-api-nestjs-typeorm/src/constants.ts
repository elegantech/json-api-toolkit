// Re-exported for facade parity: consumers importing constants from this
// package keep working without reaching into @elegantech/json-api-core.
export {
  DEFAULT_PAGE_SIZE,
  JSON_API_MEDIA_TYPE,
  JSON_API_VERSION_1_0,
  JSON_API_VERSION_1_1,
  JSON_API_VERSION_DEFAULT,
  type JsonApiOperation,
  type JsonApiVersion,
} from '@elegantech/json-api-core';

/**
 * @internal
 */
export const JSON_API_OPERATION_METADATA = 'jsonapi.operation' as const;

/**
 * @internal
 */
export const JSON_API_RAW_RESPONSE_METADATA = 'jsonapi.rawResponse' as const;

/**
 * @internal
 */
export const JSON_API_RAW_BODY_METADATA = 'jsonapi.rawBody' as const;

/**
 * @internal
 */
export const JSON_API_BODY_METADATA_KEY = 'jsonapi.body.dto' as const;

/**
 * @internal
 */
export const JSON_API_EXTRA_MODELS_KEY = 'jsonapi.extraModels' as const;

/**
 * @internal
 */
export const JSON_API_RESOURCE_FIELD_METADATA = 'jsonapi.resourceField' as const;

/**
 * @internal
 */
export const JSON_API_PRODUCES_METADATA = 'jsonapi.produces' as const;

/**
 * @internal
 */
export const JSON_API_OBJECT_METADATA = 'jsonapi.object' as const;

/**
 * The relationships an `include` path can chain: `comments.author.avatar` has three. A path may return to a resource
 * type it has been through, so its length is all that keeps a request from asking for one join after another.
 *
 * @internal
 */
export const MAX_INCLUDE_DEPTH = 3;

/**
 * The name `@IsJsonApiFilter()` registers its constraint under, which tells the DTOs that declare a `filter`.
 *
 * @internal
 */
export const JSON_API_FILTER_CONSTRAINT = 'IsJsonApiFilter' as const;
