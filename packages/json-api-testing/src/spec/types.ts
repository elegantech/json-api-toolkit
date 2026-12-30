import type {
  IJsonApiErrorsResponse,
  IJsonApiObject,
  JsonApiLink,
  JsonApiResponse,
  JsonApiVersion,
} from '@elegantech/json-api-core';

/**
 * A single problem found while validating a value against the JSON:API specification.
 *
 * @since 0.1.0
 */
export interface JsonApiIssue {
  /**
   * Location of the offending value, as a `$`-rooted path (e.g. `$.data[0].type`).
   */
  path: string;

  /**
   * Human-readable description of the problem.
   */
  message: string;

  /**
   * Short hint of the JSON:API specification section the violated rule comes from (e.g. `document-top-level`).
   */
  spec?: string;
}

/**
 * Options accepted by every validator, assertion and matcher of this package.
 *
 * @since 0.1.0
 */
export interface ValidateOptions {
  /**
   * JSON:API specification version to validate against. Defaults to `'1.1'`.
   */
  version?: JsonApiVersion;
}

/**
 * Document whose primary data is `null` (e.g. fetching an empty to-one relationship).
 *
 * @since 0.1.0
 */
export interface IJsonApiNullDataDocument {
  data: null;
  links?: Record<string, JsonApiLink>;
  meta?: Record<string, unknown>;
  jsonapi?: IJsonApiObject;
}

/**
 * Document carrying only top-level `meta` information.
 *
 * @since 0.1.0
 */
export interface IJsonApiMetaDocument {
  meta: Record<string, unknown>;
  links?: Record<string, JsonApiLink>;
  jsonapi?: IJsonApiObject;
}

/**
 * Union of the top-level JSON:API document shapes asserted by `assertJsonApiDocument`.
 *
 * Note that JSON:API 1.1 also allows resources identified only by `lid` (client-generated documents); those pass
 * validation but are not representable by the stricter core types, which require `id`.
 *
 * @since 0.1.0
 */
export type JsonApiDocument =
  | JsonApiResponse
  | IJsonApiErrorsResponse
  | IJsonApiNullDataDocument
  | IJsonApiMetaDocument;

/**
 * A resource identifier object: `type` plus `id` (or `lid` for client-generated resources under JSON:API 1.1).
 *
 * @since 0.1.0
 */
export interface JsonApiResourceIdentifier {
  type: string;
  id?: string;

  /**
   * Local identifier for client-generated resources (JSON:API 1.1 only).
   */
  lid?: string;
  meta?: Record<string, unknown>;
}
