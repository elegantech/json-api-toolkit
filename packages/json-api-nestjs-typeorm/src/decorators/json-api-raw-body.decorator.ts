import type { StandardSchemaV1 } from '@standard-schema/spec';

import { SetMetadata } from '@nestjs/common';

import { JSON_API_RAW_BODY_METADATA } from '#/constants.js';

/**
 * Marks a request-body DTO **class** as a raw (non-JSON:API) document — flat and camelCase, with no `data` envelope
 * (e.g. the OAuth 2.0-flat `/auth/*` bodies).
 *
 * The {@link JsonApiValidationPipe} reads this off the validated `metatype`, so validation errors on such a body get
 * plain RFC 6901 JSON Pointers rooted at the body (`/credentials/password`) instead of JSON:API resource pointers
 * (`/data/attributes/credentials/password`). It is honoured by the global pipe and any param-level instance alike,
 * since both receive the same `metatype`.
 *
 * The request-side counterpart of {@link JsonApiRawResponse}.
 *
 * @since 0.1.0
 */
export const JsonApiRawBody = (): ClassDecorator => SetMetadata(JSON_API_RAW_BODY_METADATA, true);

/**
 * The Standard Schema counterpart of {@link JsonApiRawBody}: marks a schema (Zod, Valibot, ArkType, …) as describing a
 * raw, non-JSON:API request body, so its validation errors get plain RFC 6901 JSON Pointers rooted at the body.
 *
 * A class DTO carries the marker in its own reflection metadata; a schema is a plain object, so the marker is written
 * onto the schema itself under the very same key. That is what makes it visible to the global pipe and to any
 * param-level instance alike — both receive the same schema through `ArgumentMetadata.schema`, exactly as both receive
 * the same `metatype` for a class DTO. A module-scoped registry would not do: `reflect-metadata` keeps a single
 * process-wide store, so the mark survives a package loaded through more than one specifier.
 *
 * Returns the schema, so it can wrap the declaration in place:
 *
 * ```ts
 * const credentialsSchema = jsonApiRawBodySchema(z.object({ password: z.string().min(1) }));
 * ```
 *
 * @since 0.1.0
 */
export const jsonApiRawBodySchema = <TSchema extends StandardSchemaV1>(schema: TSchema): TSchema => {
  Reflect.defineMetadata(JSON_API_RAW_BODY_METADATA, true, schema);

  return schema;
};

/**
 * Whether a schema was marked with {@link jsonApiRawBodySchema}.
 *
 * @since 0.1.0
 */
export const isJsonApiRawBodySchema = (schema: StandardSchemaV1): boolean =>
  Reflect.getMetadata(JSON_API_RAW_BODY_METADATA, schema) === true;
