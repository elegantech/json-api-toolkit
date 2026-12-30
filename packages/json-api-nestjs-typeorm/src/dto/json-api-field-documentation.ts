import { DECORATORS } from '@nestjs/swagger';

import type { ClassType } from '@elegantech/json-api-core';

import { getJsonApiResourceFieldOptions } from '#/decorators/json-api-resource-field.decorator.js';

/**
 * The static method through which a class describes its properties to Swagger. The `@nestjs/swagger` CLI plugin
 * generates one on every class it processes; the DTO factory sets one on every class it generates.
 *
 * @internal
 */
export const OPENAPI_METADATA_FACTORY = '_OPENAPI_METADATA_FACTORY';

/**
 * The OpenAPI documentation of one resource field, in Swagger's own keys. `examples` is a fresh, mutable array, as
 * `@ApiProperty` types it.
 *
 * @internal
 */
export interface IJsonApiFieldDocumentation {
  description?: string;
  example?: unknown;
  examples?: unknown[];
  deprecated?: true;
}

/**
 * Which kind of field is documented. A relationship takes no example: its linkage has a fixed shape.
 *
 * @internal
 */
export type JsonApiDocumentedField = 'attribute' | 'relationship';

type DocumentationSource = Partial<Record<keyof IJsonApiFieldDocumentation, unknown>>;

type PluginMetadataFactory = () => Record<string, DocumentationSource | undefined>;

/**
 * Keeps the documentation members of `source` that carry a value. An empty `description` or `examples` documents
 * nothing, so it is dropped rather than published empty.
 */
const pickDocumentation = (source: DocumentationSource): IJsonApiFieldDocumentation => ({
  ...(typeof source.description === 'string' && source.description !== '' ? { description: source.description } : {}),
  ...(source.example === undefined ? {} : { example: source.example }),
  ...(Array.isArray(source.examples) && source.examples.length > 0
    ? { examples: [...(source.examples as unknown[])] }
    : {}),
  ...(source.deprecated === true ? { deprecated: true } : {}),
});

const declaresExamples = (documentation: IJsonApiFieldDocumentation): boolean =>
  documentation.example !== undefined || documentation.examples !== undefined;

const withoutExamples = ({
  example: _example,
  examples: _examples,
  ...rest
}: IJsonApiFieldDocumentation): IJsonApiFieldDocumentation => rest;

/**
 * What `@JsonApiResourceField` documents on `property` — its documentation members, without the access ones. A
 * relationship that declares an example throws: the decorator cannot tell the two kinds of field apart, so the mistake
 * surfaces here, when a document is built, rather than being published as an example nothing could match.
 *
 * @internal
 */
export const getDeclaredFieldDocumentation = (
  resource: ClassType<object>,
  property: string,
  field: JsonApiDocumentedField
): IJsonApiFieldDocumentation => {
  const options = getJsonApiResourceFieldOptions(resource, property);

  const documentation = options ? pickDocumentation(options) : {};

  if (field === 'relationship' && declaresExamples(documentation)) {
    throw new Error(
      `@JsonApiResourceField on ${resource.name}.${property} declares an example, but ${property} is a relationship: ` +
        'its linkage has a fixed shape, so only `description` and `deprecated` apply.'
    );
  }

  return documentation;
};

/**
 * What the `@nestjs/swagger` CLI plugin extracted from the JSDoc of `property` (with `introspectComments`): the summary
 * as `description`, `@example` as `example` — `examples` when there are several — and `@deprecated` as `deprecated`.
 * Nothing else the plugin generates is taken, its `type` and `required` least of all: the documents derive those from
 * the entity and the field access, and they differ from one document to the next.
 *
 * The plugin hangs one factory on each class it processes, describing that class's own properties, so the class chain
 * is walked until one describes `property` — an inherited property is found on the class that declares it. Only own
 * statics are read, since a static is inherited too: each class in the chain is asked once, about its own properties.
 *
 * Read lazily, when Swagger asks for the document: an application built with SWC hands the plugin's output over in
 * `SwaggerModule.loadPluginMetadata()`, at bootstrap — after every document was built at class-definition time.
 */
const getCommentFieldDocumentation = (resource: ClassType<object>, property: string): IJsonApiFieldDocumentation => {
  let current: unknown = resource;

  while (typeof current === 'function' && current !== Function.prototype) {
    const factory: unknown = Object.hasOwn(current, OPENAPI_METADATA_FACTORY)
      ? (current as unknown as Record<string, unknown>)[OPENAPI_METADATA_FACTORY]
      : undefined;

    const metadata = typeof factory === 'function' ? (factory as PluginMetadataFactory)()[property] : undefined;

    if (metadata) {
      return pickDocumentation(metadata);
    }

    current = Object.getPrototypeOf(current);
  }

  return {};
};

/**
 * The documentation a document publishes for one field: the `@JsonApiResourceField` declaration first, the JSDoc for
 * whatever it leaves out. The examples count as a single member — a declared `example` silences the JSDoc's `examples`
 * too, or the field would be published with both. A relationship keeps no JSDoc example: a code comment serves the
 * people reading the code as much as the API, and on a relationship it cannot describe the linkage.
 *
 * @internal
 */
export const resolveFieldDocumentation = (
  resource: ClassType<object>,
  property: string,
  field: JsonApiDocumentedField
): IJsonApiFieldDocumentation => {
  const declared = getDeclaredFieldDocumentation(resource, property, field);

  const comments = getCommentFieldDocumentation(resource, property);

  const inherited = field === 'relationship' || declaresExamples(declared) ? withoutExamples(comments) : comments;

  return { ...inherited, ...declared };
};

/**
 * Wraps a generated class's property metadata so that each property also carries its field's documentation, resolved
 * every time Swagger calls the factory — see {@link getCommentFieldDocumentation} for why it cannot be resolved once.
 *
 * Swagger merges this factory's output under what `@ApiProperty` already recorded on the class (`overrideExisting:
 * false`), so the declared documentation the factory also applies eagerly keeps its place, and the JSDoc only fills
 * what is left.
 *
 * @internal
 */
export const documentedMetadataFactory =
  <TMetadata extends object>(
    resource: ClassType<object>,
    metadata: Readonly<Record<string, TMetadata>>,
    field: JsonApiDocumentedField
  ): (() => Record<string, TMetadata & IJsonApiFieldDocumentation>) =>
  () =>
    Object.fromEntries(
      Object.entries(metadata).map(([property, entry]) => [
        property,
        { ...resolveFieldDocumentation(resource, property, field), ...entry },
      ])
    );

/**
 * Merges what `@JsonApiResourceField` documents into the `@ApiProperty` metadata of a plain (non-entity) resource
 * class. Such a class describes itself, and its responses reference its own schema, so this is the only way the
 * declaration reaches them; the declaration wins over the class's own `@ApiProperty`, as it does over JSDoc.
 *
 * Only properties `@ApiProperty` already describes are touched: one it does not is not part of the schema, and applying
 * metadata to it would add it with whatever type the reflection metadata happens to hold. A declared example replaces
 * both of the class's example keys, for the same reason {@link resolveFieldDocumentation} counts them as one member.
 * Idempotent — the same declaration merged twice yields the same metadata.
 *
 * @internal
 */
export const documentPlainResourceFields = (resource: ClassType<object>): void => {
  const prototype = resource.prototype as object;

  const described = (Reflect.getMetadata(DECORATORS.API_MODEL_PROPERTIES_ARRAY, prototype) ?? []) as unknown[];

  for (const entry of described) {
    if (typeof entry !== 'string' || !entry.startsWith(':')) {
      continue;
    }

    const property = entry.slice(1);

    const declared = getDeclaredFieldDocumentation(resource, property, 'attribute');

    if (Object.keys(declared).length === 0) {
      continue;
    }

    const existing = (Reflect.getMetadata(DECORATORS.API_MODEL_PROPERTIES, prototype, property) ?? {}) as Record<
      string,
      unknown
    >;

    const { example: _example, examples: _examples, ...withoutExistingExamples } = existing;

    Reflect.defineMetadata(
      DECORATORS.API_MODEL_PROPERTIES,
      { ...(declaresExamples(declared) ? withoutExistingExamples : existing), ...declared },
      prototype,
      property
    );
  }
};
