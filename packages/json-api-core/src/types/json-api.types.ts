/**
 * @since 0.1.0
 */
export interface ILinkObject {
  href: string;
  meta?: Record<string, unknown>;
}

/**
 * @since 0.1.0
 */
export type JsonApiLink = ILinkObject | string | null;

/**
 * @since 0.1.0
 */
export interface IJsonApiObject {
  version?: string;
  meta?: Record<string, unknown>;
}

/**
 * @since 0.1.0
 */
export interface IJsonApiResourceData<TAttributes extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  type: string;
  attributes?: TAttributes;
  relationships?: IJsonApiRelationships;
  meta?: Record<string, unknown>;
}

/**
 * @since 0.1.0
 */
export type IJsonApiResourceRelationshipData = Omit<IJsonApiResourceData, 'attributes'>;

/**
 * @since 0.1.0
 */
export interface IJsonApiRelationship {
  data: null | IJsonApiResourceRelationshipData | IJsonApiResourceRelationshipData[];
}

/**
 * @since 0.1.0
 */
export type IJsonApiRelationships = Record<string, IJsonApiRelationship>;

/**
 * @since 0.1.0
 */
export interface IJsonApiSingleResponse {
  data: IJsonApiResourceData;
  included?: IJsonApiResourceData[];
  links?: Record<string, JsonApiLink>;
  meta?: Record<string, unknown>;
  jsonapi?: IJsonApiObject;
}

/**
 * @since 0.1.0
 */
export interface IJsonApiMultipleResponse {
  data: IJsonApiResourceData[];
  included?: IJsonApiResourceData[];
  links?: Record<string, JsonApiLink>;
  meta?: Record<string, unknown>;
  jsonapi?: IJsonApiObject;
}

/**
 * @since 0.1.0
 */
export type JsonApiResponse = IJsonApiSingleResponse | IJsonApiMultipleResponse;

/**
 * Structural shape consumed by serializers. Any object carrying an `id` and a constructor with `@JsonApiResource()`
 * metadata qualifies — extra properties are allowed structurally, so plain entities fit without an index signature.
 *
 * @since 0.1.0
 */
export type EntityResource = { id: string | number };

/**
 * @since 0.1.0
 */
export interface IMultipleEntityResource {
  meta: Record<string, unknown>;
  data: EntityResource[];
}

/**
 * @since 0.1.0
 */
export interface ISingleEntityResource {
  meta: Record<string, unknown>;
  data: EntityResource;
}

/**
 * @since 0.1.0
 */
export interface ICrudMetadata {
  totalItems: number;
  itemCount: number;
  itemsPerPage: number;
  totalPages: number;
  currentPage: number;
}

/**
 * @since 0.1.0
 */
export interface IFindAllResponse<T> {
  data: T[];
  meta: ICrudMetadata;
}

/**
 * Pagination meta of a collection whose size is unknown — typically one served from an upstream that pages without a
 * total. It says whether a next page exists instead of how many there are, so the document links `next` (and `first` /
 * `prev`) but never `last`.
 *
 * @since 0.1.0
 */
export interface IOpenEndedPageMetadata {
  itemCount: number;
  itemsPerPage: number;
  currentPage: number;
  hasNextPage: boolean;
}

/**
 * @since 0.1.0
 */
export interface IFindOpenEndedPageResponse<T> {
  data: T[];
  meta: IOpenEndedPageMetadata;
}

/**
 * Keys in `T` whose values represent JSON:API relationships. Detection is structural — any property whose value is an
 * object with `id` (or array of such objects) qualifies. Runtime consumers use the decorator registry to refine this at
 * request time.
 *
 * @since 0.1.0
 */
export type RelationKeys<T> = {
  [K in keyof T]-?: Extract<NonNullable<T[K]>, { id: string | number } | { id: string | number }[]> extends never
    ? never
    : K;
}[keyof T];

/**
 * Keys in `T` typed as functions; excluded when building attribute DTOs.
 *
 * @since 0.1.0
 */
export type FunctionKeys<T> = {
  [K in keyof T]-?: T[K] extends (...args: never[]) => unknown ? K : never;
}[keyof T];

/**
 * Attribute shape for JSON:API DTOs: omits functions and detected relations.
 *
 * @since 0.1.0
 */
export type JsonApiAttributes<TEntity extends object> = Omit<TEntity, FunctionKeys<TEntity> | RelationKeys<TEntity>> &
  Record<string, unknown>;
