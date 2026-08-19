export const JSON_API_MEDIA_TYPE = 'application/vnd.api+json' as const;

export const DEFAULT_PAGE_SIZE = 25;

export const JSON_API_VERSION_1_0 = '1.0' as const;

export const JSON_API_VERSION_1_1 = '1.1' as const;

/**
 * JSON:API specification versions supported by the toolkit.
 *
 * @see {@link https://jsonapi.org/format/}
 */
export type JsonApiVersion = typeof JSON_API_VERSION_1_0 | typeof JSON_API_VERSION_1_1;

/**
 * Version stamped in the top-level `jsonapi.version` member unless overridden.
 */
export const JSON_API_VERSION_DEFAULT: JsonApiVersion = JSON_API_VERSION_1_1;

export type JsonApiOperation =
  | 'fetchCollection'
  | 'fetchResource'
  | 'create'
  | 'update'
  | 'delete'
  | 'restore'
  | 'fetchRelationship'
  | 'replaceRelationship'
  | 'addRelationship'
  | 'removeRelationship';
