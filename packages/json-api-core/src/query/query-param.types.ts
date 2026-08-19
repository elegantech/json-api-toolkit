/**
 * JSON:API sparse fieldsets object: `{ [resourceType]: string[] }`.
 *
 * @see {@link https://jsonapi.org/format/1.1/#fetching-sparse-fieldsets}
 */
export type JsonApiFieldsDto = Record<string, string[]>;

/**
 * Raw `filter` object as parsed from the query string.
 */
export type JsonApiFilterDto = Record<string, unknown>;
