export interface ILinkObject {
  href: string;
  meta?: Record<string, unknown>;
}

export type JsonApiLink = ILinkObject | string | null;

export interface IJsonApiObject {
  version?: string;
  meta?: Record<string, unknown>;
}

export interface IJsonApiResourceData<TAttributes extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  type: string;
  attributes?: TAttributes;
  relationships?: IJsonApiRelationships;
  meta?: Record<string, unknown>;
}

export type IJsonApiResourceRelationshipData = Omit<IJsonApiResourceData, 'attributes'>;

export interface IJsonApiRelationship {
  data: null | IJsonApiResourceRelationshipData | IJsonApiResourceRelationshipData[];
}

export type IJsonApiRelationships = Record<string, IJsonApiRelationship>;

export interface IJsonApiSingleResponse {
  data: IJsonApiResourceData;
  included?: IJsonApiResourceData[];
  links?: Record<string, JsonApiLink>;
  meta?: Record<string, unknown>;
  jsonapi?: IJsonApiObject;
}

export interface IJsonApiMultipleResponse {
  data: IJsonApiResourceData[];
  included?: IJsonApiResourceData[];
  links?: Record<string, JsonApiLink>;
  meta?: Record<string, unknown>;
  jsonapi?: IJsonApiObject;
}

export type JsonApiResponse = IJsonApiSingleResponse | IJsonApiMultipleResponse;

/**
 * Structural shape consumed by serializers. Any object carrying an `id` and a constructor with `@JsonApiResource()`
 * metadata qualifies — extra properties are allowed structurally, so plain entities fit without an index signature.
 */
export type EntityResource = { id: string | number };

export interface IMultipleEntityResource {
  meta: Record<string, unknown>;
  data: EntityResource[];
}

export interface ISingleEntityResource {
  meta: Record<string, unknown>;
  data: EntityResource;
}

export interface ICrudMetadata {
  totalItems: number;
  itemCount: number;
  itemsPerPage: number;
  totalPages: number;
  currentPage: number;
}

export interface IFindAllResponse<T> {
  data: T[];
  meta: ICrudMetadata;
}

/**
 * Pagination meta of a collection whose size is unknown — typically one served from an upstream that pages without a
 * total. It says whether a next page exists instead of how many there are, so the document links `next` (and `first` /
 * `prev`) but never `last`.
 */
export interface IOpenEndedPageMetadata {
  itemCount: number;
  itemsPerPage: number;
  currentPage: number;
  hasNextPage: boolean;
}

export interface IFindOpenEndedPageResponse<T> {
  data: T[];
  meta: IOpenEndedPageMetadata;
}

/**
 * Keys in `T` whose values represent JSON:API relationships. Detection is structural — any property whose value is an
 * object with `id` (or array of such objects) qualifies. Runtime consumers use the decorator registry to refine this at
 * request time.
 */
export type RelationKeys<T> = {
  [K in keyof T]-?: Extract<NonNullable<T[K]>, { id: string | number } | { id: string | number }[]> extends never
    ? never
    : K;
}[keyof T];

/**
 * Keys in `T` typed as functions; excluded when building attribute DTOs.
 */
export type FunctionKeys<T> = {
  [K in keyof T]-?: T[K] extends (...args: never[]) => unknown ? K : never;
}[keyof T];

/**
 * Attribute shape for JSON:API DTOs: omits functions and detected relations.
 */
export type JsonApiAttributes<TEntity extends object> = Omit<TEntity, FunctionKeys<TEntity> | RelationKeys<TEntity>> &
  Record<string, unknown>;
