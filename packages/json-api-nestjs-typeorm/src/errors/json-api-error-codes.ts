/**
 * Codes the JSON:API write layer itself emits — refusals about the **shape of the request**, not about the caller
 * (`auth/*`) or the deployment (`api/*`). Domain services keep raising their own namespaced codes.
 *
 * @since 0.1.0
 */
export const JSON_API_ERROR_CODES = {
  /**
   * A `PATCH` sent `{ data: null }` for a relationship the resource cannot exist without (`422`). Same rule the write
   * DTO applies to a `NOT NULL` column: refuse the null here rather than let it reach the constraint as a `500`.
   */
  REQUIRED_RELATIONSHIP: 'json-api/REQUIRED_RELATIONSHIP',

  /**
   * A collection was queried without a `filter[...]` the route requires (`assertRequiredFilters`); `source.parameter`
   * names it. Usually `400`; `403` where that filter is what scopes the collection to the caller, since there its
   * absence is not a malformed request but one this caller may not make.
   */
  REQUIRED_FILTER: 'json-api/REQUIRED_FILTER',

  /**
   * A query parameter the endpoint does not read (`400`): one it does not know, or one of JSON:API it does not support
   * there, such as `sort` for a single resource or `include` for a relationship. `source.parameter` names it.
   *
   * @since 0.10.0
   */
  UNSUPPORTED_QUERY_PARAMETER: 'json-api/UNSUPPORTED_QUERY_PARAMETER',

  /**
   * An update whose `data.id` is not the id of the resource it updates (`409`); `source.pointer` is `/data/id`.
   *
   * @since 0.2.0
   */
  RESOURCE_ID_MISMATCH: 'json-api/RESOURCE_ID_MISMATCH',

  /**
   * A URL with an id the key of the resource could never hold, such as `/articles/undefined` (`404`). The status is the
   * one of any resource that does not exist; the code tells a client that it built the URL wrong.
   *
   * @since 0.5.3
   */
  INVALID_RESOURCE_ID: 'json-api/INVALID_RESOURCE_ID',

  /**
   * A document that creates a resource and names its `data.id` (`403`): the server assigns ids. `source.pointer` is
   * `/data/id`.
   *
   * @since 0.2.0
   */
  CLIENT_GENERATED_ID: 'json-api/CLIENT_GENERATED_ID',

  /**
   * A write document with a field the resource serves and does not let clients set on that operation (`403`): one
   * TypeORM maintains, one declared `readOnly`, or one the options of the document leave out. `source.pointer` names
   * it.
   *
   * @since 0.6.0
   */
  READ_ONLY_FIELD: 'json-api/READ_ONLY_FIELD',

  /**
   * A relationship that names a resource only by its `lid` (`422`): resolving the ones the same request creates is
   * optional in JSON:API, and not supported. `source.pointer` is the `lid`.
   *
   * @since 0.6.0
   */
  UNSUPPORTED_LOCAL_ID: 'json-api/UNSUPPORTED_LOCAL_ID',

  /**
   * A write that links to a resource that does not exist (`404`), one error for each; `source.pointer` is the `id` that
   * names it.
   *
   * @since 0.3.1
   */
  RELATED_RESOURCE_NOT_FOUND: 'json-api/RELATED_RESOURCE_NOT_FOUND',
} as const;

/**
 * @since 0.1.0
 */
export type JsonApiErrorCode = (typeof JSON_API_ERROR_CODES)[keyof typeof JSON_API_ERROR_CODES];
