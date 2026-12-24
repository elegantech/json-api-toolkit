/**
 * JSON:API sparse fieldsets object: `{ [resourceType]: string[] }`.
 *
 * @see {@link https://jsonapi.org/format/1.1/#fetching-sparse-fieldsets}
 */
export type JsonApiFieldsDto = Record<string, string[]>;

/**
 * `filter` object in the structure the toolkit reads, with `$` operators and nested relations. `parseFilterParameters`
 * builds it from the parameters of a URL.
 */
export type JsonApiFilterDto = Record<string, unknown>;
