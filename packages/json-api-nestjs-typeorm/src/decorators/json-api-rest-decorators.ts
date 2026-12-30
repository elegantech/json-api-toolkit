import { applyDecorators, Delete, Get, Patch, Post, SetMetadata, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiHeader,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotAcceptableResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
  getSchemaPath,
  type OpenAPIObject,
} from '@nestjs/swagger';
import pluralize from 'pluralize-esm';

import type { ResourceClass } from '@elegantech/json-api-core';

import {
  JSON_API_MEDIA_TYPE,
  JSON_API_OPERATION_METADATA,
  JSON_API_RAW_RESPONSE_METADATA,
  type JsonApiOperation,
} from '#/constants.js';
import { getJsonApiResourceObjectDto } from '#/dto/json-api-dto-factory.js';
import { documentPlainResourceFields } from '#/dto/json-api-field-documentation.js';
import { isTypeOrmEntityClass } from '#/entity/entity-introspection.js';
import { JsonApiQueryParametersGuard } from '#/guards/json-api-query-parameters.guard.js';
import { getJsonApiResourceMetadata, getJsonApiResourceType } from '#/utils/json-api-resource-type.js';

import { buildAlert } from './api-operation-extras.decorator.js';
import { buildJsonApiQueryParamsDecorators } from './json-api-query-params.helper.js';
import { jsonApiErrorsResponseReference } from './json-api-swagger.helpers.js';

/**
 * @since 0.1.0
 */
export interface IJsonApiCollectionRouteOptions {
  /**
   * Overrides the resource path segment (e.g., `users` or `events/:event/markets`).
   */
  pathSegment?: string;
}

/**
 * @since 0.1.0
 */
export interface IJsonApiResourceRouteOptions extends IJsonApiCollectionRouteOptions {
  /**
   * Overrides the auto-generated route parameter name (e.g., `userId`).
   *
   * Set to `null` to register a resource route without an `:id` segment (useful for virtual aliases such as `/me`).
   */
  paramName?: string | null;
}

/**
 * @since 0.1.0
 */
export type JsonApiRouteChainItem = string | ResourceClass | readonly [ResourceClass, IJsonApiResourceRouteOptions?];

const PARAM_PATTERN = /:[A-Za-z0-9_]+/;

const isResourceClass = (value: unknown): value is ResourceClass => typeof value === 'function';

const isEntityChainEntry = (
  value: JsonApiRouteChainItem
): value is readonly [ResourceClass, IJsonApiResourceRouteOptions?] =>
  Array.isArray(value) && value.length > 0 && isResourceClass(value[0]);

const isRouteOptions = (value: unknown): value is IJsonApiCollectionRouteOptions =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizePathSegment = (segment: string): string => segment.replaceAll(/^\/+|\/+$/g, '');

const joinPathSegments = (...segments: string[]): string => {
  const cleaned = segments.map((segment) => normalizePathSegment(segment)).filter((segment) => segment.length > 0);

  return `/${cleaned.join('/')}`;
};

const camelCase = (input: string): string =>
  input
    .replaceAll(/[-_]+(.)/g, (_match, char: string) => char.toUpperCase())
    .replaceAll(/^(.)/g, (_match, char: string) => char.toLowerCase());

/**
 * Turn a path segment into an OpenAPI tag label: `customer-coaches` → "Customer Coaches", `measurements` →
 * "Measurements". Any `:param` token is dropped, so a segment carrying one contributes only its literal words.
 */
const humanizeSegment = (segment: string): string =>
  segment
    .split('/')
    .filter((part) => part.length > 0 && !part.startsWith(':'))
    .flatMap((part) => part.split('-'))
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

// Real singularization (not a naive trailing-`s` strip): `coaches` → `coach`,
// `identities` → `identity`. Same engine the DB naming strategy pluralizes with.
const singular = (input: string): string => pluralize.singular(input);

/**
 * @since 0.1.0
 */
export const resolveParamName = (
  options: IJsonApiResourceRouteOptions | undefined,
  resourceType: string
): string | null => {
  if (options !== undefined && Object.prototype.hasOwnProperty.call(options, 'paramName')) {
    return options.paramName ?? null;
  }

  return camelCase(singular(resourceType));
};

/**
 * @since 0.1.0
 */
export const buildJsonApiCollectionPath = (entity: ResourceClass, options?: IJsonApiCollectionRouteOptions): string => {
  const resourceType = getJsonApiResourceType(entity);

  const basePath = options?.pathSegment ?? `/${resourceType}`;

  return basePath.startsWith('/') ? basePath : `/${basePath}`;
};

/**
 * @since 0.1.0
 */
export const buildJsonApiResourcePath = (entity: ResourceClass, options?: IJsonApiResourceRouteOptions): string => {
  const resourceType = getJsonApiResourceType(entity);

  const basePath = options?.pathSegment ?? `/${resourceType}`;

  const normalized = basePath.startsWith('/') ? basePath : `/${basePath}`;

  const paramName = resolveParamName(options, resourceType);

  if (PARAM_PATTERN.test(normalized) || paramName === null) {
    return normalized;
  }

  return `${normalized}/:${paramName}`;
};

/**
 * @since 0.1.0
 */
export const buildJsonApiRelationshipPath = (
  entity: ResourceClass,
  relationshipName: string,
  options?: IJsonApiResourceRouteOptions
): string => `${buildJsonApiResourcePath(entity, options)}/relationships/${relationshipName}`;

const resolveChainItem = (
  item: JsonApiRouteChainItem
): {
  segment: string;
  entity: ResourceClass | null;
  options: IJsonApiResourceRouteOptions | undefined;
} => {
  if (typeof item === 'string') {
    return { segment: item, entity: null, options: undefined };
  }

  if (isEntityChainEntry(item)) {
    const [entity, options] = item;

    return { segment: getJsonApiResourceType(entity), entity, options };
  }

  if (isResourceClass(item)) {
    return { segment: getJsonApiResourceType(item), entity: item, options: undefined };
  }

  throw new TypeError('JsonApi route chain items must be strings or entity classes.');
};

/**
 * @since 0.1.0
 */
export const normalizeRouteChain = (
  entityOrChain: ResourceClass | JsonApiRouteChainItem,
  optionsOrChain?: IJsonApiCollectionRouteOptions | JsonApiRouteChainItem,
  restChain: JsonApiRouteChainItem[] = []
): JsonApiRouteChainItem[] | null => {
  if (
    isResourceClass(entityOrChain) &&
    (optionsOrChain === undefined || isRouteOptions(optionsOrChain)) &&
    restChain.length === 0
  ) {
    return null;
  }

  const chain: JsonApiRouteChainItem[] = [entityOrChain];

  if (optionsOrChain !== undefined) {
    if (isRouteOptions(optionsOrChain)) {
      if (restChain.length === 0) {
        return null;
      }

      throw new TypeError('JsonApi route chains cannot mix options objects with additional chain items.');
    }

    chain.push(optionsOrChain);
  }

  if (restChain.length > 0) {
    chain.push(...restChain);
  }

  return chain;
};

/**
 * @since 0.1.0
 */
export const resolveChainEntity = (
  entityOrChain: ResourceClass | JsonApiRouteChainItem,
  optionsOrChain?: IJsonApiCollectionRouteOptions | JsonApiRouteChainItem,
  restChain: JsonApiRouteChainItem[] = []
): ResourceClass => {
  const chain = normalizeRouteChain(entityOrChain, optionsOrChain, restChain);

  if (!chain) {
    if (!isResourceClass(entityOrChain)) {
      throw new TypeError('JsonApi route chain requires at least one entity.');
    }

    return entityOrChain;
  }

  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const item = chain[index];

    if (isEntityChainEntry(item)) {
      return item[0];
    }

    if (isResourceClass(item)) {
      return item;
    }
  }

  throw new TypeError('JsonApi route chain requires at least one entity.');
};

/**
 * @since 0.1.0
 */
export const buildJsonApiRouteFromChain = (
  chain: JsonApiRouteChainItem[],
  options: { terminal: 'collection' | 'resource' }
): string => {
  const segments: string[] = [];

  for (let index = 0; index < chain.length; index += 1) {
    const { segment, entity, options: itemOptions } = resolveChainItem(chain[index]);

    const isLast = index === chain.length - 1;

    if (!entity) {
      segments.push(segment);

      continue;
    }

    const resourceType = getJsonApiResourceType(entity);

    const resourceSegment = itemOptions?.pathSegment ?? segment;

    const paramName = resolveParamName(itemOptions, resourceType);

    const hasParam = PARAM_PATTERN.test(resourceSegment);

    if (isLast && options.terminal === 'collection') {
      segments.push(resourceSegment);

      continue;
    }

    if (hasParam || paramName === null) {
      segments.push(resourceSegment);

      continue;
    }

    segments.push(`${resourceSegment}/:${paramName}`);
  }

  return joinPathSegments(...segments);
};

/**
 * Breadcrumb separator between a nested route's parent and child tag labels.
 */
const TAG_SEPARATOR = ' » ';

/**
 * Derives the OpenAPI tags for a route so controllers need no `@ApiTags`. A single resource gets its humanized resource
 * type ("Customer Coaches"). A chained (nested) route gets two: the humanized segments joined by the breadcrumb
 * ("Customer Profiles » Measurements"), and the child resource's own label ("Customer Profile Measurements") — without
 * the second, whoever looks for how to create a resource under its own tag does not find a create that only exists
 * nested under its parent. The breadcrumb honours each chain item's `pathSegment` override, so the short relation
 * segment wins over the full child resource type. Tags are applied **additively** via `@ApiTags`, so a route's own
 * `@ApiTags(...)` still layers extra tags on top.
 */
const resolveOperationTags = (entity: ResourceClass, chain: JsonApiRouteChainItem[] | null): string[] => {
  const ownTag = humanizeSegment(getJsonApiResourceType(entity));

  if (!chain) {
    return [ownTag];
  }

  const breadcrumb = chain
    .map((item) => {
      const { segment, options } = resolveChainItem(item);

      return humanizeSegment(options?.pathSegment ?? segment);
    })
    .join(TAG_SEPARATOR);

  return breadcrumb === ownTag ? [ownTag] : [breadcrumb, ownTag];
};

/**
 * The resource a nested route hangs off — the last entity of the chain before the terminal one — and the path param
 * that names it: the one its `pathSegment` embeds, as {@link buildJsonApiRouteFromChain} keeps it, or else the derived
 * one. `undefined` for a chain with no entity before the terminal.
 */
const resolveParentDescriptor = (
  chain: JsonApiRouteChainItem[]
): { resourceType: string; paramName: string | null } | undefined => {
  for (let index = chain.length - 2; index >= 0; index -= 1) {
    const { segment, entity, options } = resolveChainItem(chain[index]);

    if (!entity) {
      continue;
    }

    const resourceType = getJsonApiResourceType(entity);

    const embeddedParam = [...(options?.pathSegment ?? segment).matchAll(/:([A-Za-z0-9_]+)/g)].at(-1)?.[1];

    return { resourceType, paramName: embeddedParam ?? resolveParamName(options, resourceType) };
  }

  return undefined;
};

/**
 * The note a nested route's description ends with: which parent resource it hangs off and where that parent comes from.
 * Without it the nested create and a flat one read exactly alike, although the parent travels in the URL in one and in
 * the document in the other. It is an alert block (`> [!note]`), the format the docs UI already renders for the
 * lifecycle alerts, so it stands apart from the generic description of the verb.
 *
 * It deliberately does not call the route an alias of a flat one: whether a sibling route is registered is unknown
 * here, and a nested create is often the only way to create the resource. Where the sibling does exist, the route says
 * so itself with `@ApiOperationExtras`.
 */
const resolveNestingNote = (
  kind: JsonApiCrudOperation,
  resourceType: string,
  chain: JsonApiRouteChainItem[] | null
): string => {
  const parent = chain ? resolveParentDescriptor(chain) : undefined;

  if (!parent) {
    return '';
  }

  const parentReference =
    parent.paramName === null
      ? `\`${parent.resourceType}\` resource of the path`
      : `\`${parent.resourceType}\` resource named by \`:${parent.paramName}\` in the path`;

  if (kind === 'fetchCollection') {
    return buildAlert(
      'note',
      `Scoped to the parent ${parentReference} — only the \`${resourceType}\` related to it are returned.`,
      'Nested route'
    );
  }

  if (kind === 'create') {
    return buildAlert(
      'note',
      `The new \`${resourceType}\` is related to the parent ${parentReference}, so the parent comes from the URL ` +
        "instead of the document's `relationships`.",
      'Nested route'
    );
  }

  return '';
};

// Every route of this file is a JSON:API one, so each refuses the query parameters its handler does not read.
const operationMetadata = (operation: JsonApiOperation): MethodDecorator =>
  applyDecorators(SetMetadata(JSON_API_OPERATION_METADATA, operation), UseGuards(JsonApiQueryParametersGuard));

type JsonApiCrudOperation = Extract<
  JsonApiOperation,
  'fetchCollection' | 'fetchResource' | 'create' | 'update' | 'delete' | 'restore'
>;

/**
 * Normalized `ApiOperation` for a CRUD route — `description` only (no `summary`, so the docs UI keeps titling
 * operations by their route path) — plus a typed `ApiParam` for each `:param` segment (`string` / `integer` from the
 * resource's `idPropertyType`). To customize: `@ApiOperationExtras` placed above the route decorator appends domain
 * details (and lifecycle alerts) to the normalized text; a hand-written `@ApiOperation` replaces the whole operation
 * (last write wins).
 *
 * A nested route — one given its `chain` — also ends its description with the note {@link resolveNestingNote} builds,
 * naming the parent it hangs off.
 *
 * The route is also tagged via `@ApiTags(...)` with {@link resolveOperationTags}: a top-level route carries its
 * resource's derived label, a nested one the breadcrumb and that same label. Tags are additive, so a controller/route
 * may layer extra `@ApiTags(...)` on top.
 */
const documentOperation = (
  entity: ResourceClass,
  kind: JsonApiCrudOperation,
  path: string,
  chain: JsonApiRouteChainItem[] | null = null
): MethodDecorator[] => {
  const resourceType = getJsonApiResourceType(entity);

  const descriptions: Record<JsonApiCrudOperation, string> = {
    fetchCollection:
      `Fetches a collection of \`${resourceType}\` resources — filter, sort, paginate, include relationships and ` +
      'select fields via query parameters. See [JSON:API Fetching](https://jsonapi.org/format/1.1/#fetching).',
    fetchResource:
      `Fetches a single \`${resourceType}\` resource. ` +
      'See [JSON:API Fetching](https://jsonapi.org/format/1.1/#fetching).',
    create:
      `Creates a \`${resourceType}\` resource from a JSON:API document. ` +
      'See [JSON:API Creating](https://jsonapi.org/format/1.1/#crud-creating).',
    update:
      `Updates a \`${resourceType}\` resource from a JSON:API document. ` +
      'See [JSON:API Updating](https://jsonapi.org/format/1.1/#crud-updating).',
    delete:
      `Deletes a \`${resourceType}\` resource (no request body). ` +
      'See [JSON:API Deleting](https://jsonapi.org/format/1.1/#crud-deleting).',
    restore:
      `Restores a soft-deleted \`${resourceType}\` resource (no request body). Returns \`204\` by default; ` +
      '`Prefer: return=representation` returns the restored resource.',
  };

  const decorators: MethodDecorator[] = [
    ApiTags(...resolveOperationTags(entity, chain)),
    ApiOperation({ description: `${descriptions[kind]}${resolveNestingNote(kind, resourceType, chain)}` }),
  ];

  const idType = getJsonApiResourceMetadata(entity)?.idPropertyType ?? 'string';

  for (const match of path.matchAll(/:([A-Za-z0-9_]+)/g)) {
    decorators.push(
      ApiParam({ name: match[1], required: true, schema: { type: idType === 'integer' ? 'integer' : 'string' } })
    );
  }

  return decorators;
};

/**
 * Documents the `Accept` negotiation enforced by `JsonApiIncomingHeadersGuard` on every route.
 */
const documentAcceptHeader = (): MethodDecorator =>
  ApiHeader({
    name: 'Accept',
    required: false,
    description: `Use the JSON:API media type (\`${JSON_API_MEDIA_TYPE}\`).`,
    schema: { enum: [JSON_API_MEDIA_TYPE], default: JSON_API_MEDIA_TYPE },
  });

/**
 * Documents the RFC 7240 `Prefer: return=` handling implemented by `JsonApiInterceptor`: `return=minimal` collapses any
 * write response to `204 No Content`; `return=representation` asks for the resource document (delete-like operations
 * honour it only when the endpoint returns one).
 */
const documentPreferHeader = (defaultReturn: 'minimal' | 'representation'): MethodDecorator =>
  ApiHeader({
    name: 'Prefer',
    required: false,
    description:
      '`return=representation` returns the resource document (on delete-like operations only when the endpoint ' +
      'provides one); `return=minimal` returns `204 No Content`.',
    schema: {
      type: 'string',
      enum: ['return=representation', 'return=minimal'],
      default: `return=${defaultReturn}`,
    },
  });

/**
 * `204` alternative on writes — what `Prefer: return=minimal` turns the response into.
 */
const documentMinimalResponse = (): MethodDecorator =>
  ApiNoContentResponse({ description: 'No body — the request carried `Prefer: return=minimal`.' });

/**
 * JSON:API error responses every route under `@JsonApiController` can produce mechanically, regardless of domain: `400`
 * (malformed id / query member / document, or both media types refused at once), `406` (the incoming-headers guard
 * refuses an `Accept` that rules out JSON:API), `415` (it refuses a body not sent as JSON:API), `422` (the global
 * validation pipe rejects the body or query DTO) and `500` (the catch-all filter renders unexpected failures as
 * JSON:API errors). Auth responses (`401`/`403`) are deliberately NOT emitted here — this lib is auth-agnostic (guards
 * are applied per route, outside it), so guard-coupled decorators own those docs and public routes never advertise an
 * impossible `401`.
 */
const commonErrorResponses = (): MethodDecorator[] => [
  ApiBadRequestResponse({
    description: 'Malformed request — invalid id, query parameter, or document structure.',
    content: { [JSON_API_MEDIA_TYPE]: { schema: jsonApiErrorsResponseReference() } },
  }),
  ApiNotAcceptableResponse({
    description: `The \`Accept\` header does not admit \`${JSON_API_MEDIA_TYPE}\`.`,
    content: { [JSON_API_MEDIA_TYPE]: { schema: jsonApiErrorsResponseReference() } },
  }),
  ApiUnsupportedMediaTypeResponse({
    description: `The request body was not sent as \`${JSON_API_MEDIA_TYPE}\`.`,
    content: { [JSON_API_MEDIA_TYPE]: { schema: jsonApiErrorsResponseReference() } },
  }),
  ApiUnprocessableEntityResponse({
    description: 'The request body or query parameters failed validation.',
    content: { [JSON_API_MEDIA_TYPE]: { schema: jsonApiErrorsResponseReference() } },
  }),
  ApiInternalServerErrorResponse({
    description: 'Unexpected server error, rendered as a JSON:API errors document.',
    content: { [JSON_API_MEDIA_TYPE]: { schema: jsonApiErrorsResponseReference() } },
  }),
];

/**
 * @since 0.1.0
 */
export function JsonApiFetchResourceCollection(
  entity: ResourceClass,
  options?: IJsonApiCollectionRouteOptions
): MethodDecorator;

export function JsonApiFetchResourceCollection(...chain: JsonApiRouteChainItem[]): MethodDecorator;

export function JsonApiFetchResourceCollection(
  entityOrChain: ResourceClass | JsonApiRouteChainItem,
  optionsOrChain?: IJsonApiCollectionRouteOptions | JsonApiRouteChainItem,
  ...restChain: JsonApiRouteChainItem[]
): MethodDecorator {
  const chain = normalizeRouteChain(entityOrChain, optionsOrChain, restChain);

  const path = chain
    ? buildJsonApiRouteFromChain(chain, { terminal: 'collection' })
    : buildJsonApiCollectionPath(
        entityOrChain as ResourceClass,
        optionsOrChain as IJsonApiCollectionRouteOptions | undefined
      );

  const entity = resolveChainEntity(entityOrChain, optionsOrChain, restChain);

  return applyDecorators(
    Get(path),
    operationMetadata('fetchCollection'),
    ...documentOperation(entity, 'fetchCollection', path, chain),
    documentAcceptHeader(),
    ...collectionResponses(entity),
    ...commonErrorResponses(),
    ...buildJsonApiQueryParamsDecorators(entity, { isCollection: true })
  );
}

/**
 * Discriminates persisted entities from plain resource classes so the response schema can be derived. Runtime check on
 * TypeORM's metadata storage — no base class and no cast — so non-entity resources (e.g. `HealthResource`) fall through
 * to the self-described RPC envelope documentation.
 */
const isEntityResource = (resource: ResourceClass): boolean => isTypeOrmEntityClass(resource);

/**
 * The OpenAPI schema type, derived from the document: `@nestjs/swagger` does not re-export it from its index.
 */
type OpenApiSchema = NonNullable<NonNullable<OpenAPIObject['components']>['schemas']>[string];

/**
 * The resource object of an RPC resource (no TypeORM entity): fixed `type` (the resource type), `id`, and `attributes`
 * = the schema of the class itself, which describes itself with `@ApiProperty` (the `id` is declared undecorated so it
 * is not duplicated inside `attributes`). Shared by the member and collection responses, which is also why it is the
 * one place that merges the class's `@JsonApiResourceField` documentation into that schema.
 */
const rpcResourceObjectSchema = (entity: ResourceClass): OpenApiSchema => {
  documentPlainResourceFields(entity);

  return {
    type: 'object',
    properties: {
      type: { type: 'string', enum: [getJsonApiResourceType(entity)] },
      id: { type: 'string' },
      attributes: { $ref: getSchemaPath(entity) },
    },
  };
};

/**
 * JSON:API responses for resource-returning routes, derived from the entity's resource object DTO (no CLI plugin needed
 * — the generated schemas carry the `@ApiProperty` metadata). Pinned to the `application/vnd.api+json` media type so
 * the docs match the interceptor's runtime content type — and Scalar's "Try it" negotiates it, getting a wrapped
 * JSON:API body instead of the raw value. Non-entity (RPC-style) resources document a mechanical envelope built from
 * their own `@ApiProperty`-described schema instead.
 */
const resourceResponses = (
  entity: ResourceClass,
  options: { created?: boolean; notFound?: boolean; okDescription?: string } = {}
): MethodDecorator[] => {
  if (!isEntityResource(entity)) {
    // RPC resources (no TypeORM entity): the resource describes itself — its
    // properties carry `@ApiProperty` and here they are only wrapped in the
    // JSON:API envelope.
    const rpcSchema = { type: 'object', properties: { data: rpcResourceObjectSchema(entity) } };

    return [
      ApiExtraModels(entity),
      options.created
        ? ApiCreatedResponse({
            description: 'The JSON:API operation result.',
            content: { [JSON_API_MEDIA_TYPE]: { schema: rpcSchema } },
          })
        : ApiOkResponse({
            description: options.okDescription ?? 'The JSON:API operation result.',
            content: { [JSON_API_MEDIA_TYPE]: { schema: rpcSchema } },
          }),
    ];
  }

  const { DataDto, ExtraModels } = getJsonApiResourceObjectDto(entity);

  const decorators: MethodDecorator[] = [
    ApiExtraModels(...ExtraModels),
    options.created
      ? ApiCreatedResponse({
          description: 'The created JSON:API resource.',
          content: {
            [JSON_API_MEDIA_TYPE]: {
              schema: { type: 'object', properties: { data: { $ref: getSchemaPath(DataDto) } } },
            },
          },
        })
      : ApiOkResponse({
          description: options.okDescription ?? 'The JSON:API resource.',
          content: {
            [JSON_API_MEDIA_TYPE]: {
              schema: { type: 'object', properties: { data: { $ref: getSchemaPath(DataDto) } } },
            },
          },
        }),
  ];

  if (options.notFound) {
    decorators.push(
      ApiNotFoundResponse({
        description: 'No resource matches the request.',
        content: { [JSON_API_MEDIA_TYPE]: { schema: jsonApiErrorsResponseReference() } },
      })
    );
  }

  return decorators;
};

/**
 * JSON:API collection response (`{ data: [...] }`), pinned to the JSON:API media type. Non-entity (RPC-style) resources
 * get the same envelope in its collection form, built from their own `@ApiProperty`-described schema.
 */
const collectionResponses = (entity: ResourceClass): MethodDecorator[] => {
  if (!isEntityResource(entity)) {
    // Resources with no TypeORM entity: same envelope as in `resourceResponses`,
    // in its collection form — the resource describes itself via `@ApiProperty`.
    return [
      ApiExtraModels(entity),
      ApiOkResponse({
        description: 'A page of JSON:API resources.',
        content: {
          [JSON_API_MEDIA_TYPE]: {
            schema: {
              type: 'object',
              properties: { data: { type: 'array', items: rpcResourceObjectSchema(entity) } },
            },
          },
        },
      }),
    ];
  }

  const { DataDto, ExtraModels } = getJsonApiResourceObjectDto(entity);

  return [
    ApiExtraModels(...ExtraModels),
    ApiOkResponse({
      description: 'A page of JSON:API resources.',
      content: {
        [JSON_API_MEDIA_TYPE]: {
          schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: getSchemaPath(DataDto) } } } },
        },
      },
    }),
  ];
};

/**
 * `GET` one resource. Registers the route (resource type from the entity, or a `pathSegment` override) and
 * auto-documents the JSON:API success / not-found responses from the entity — so a route needs no hand-written response
 * schema.
 *
 * @since 0.1.0
 */
export const JsonApiFetchResource = (entity: ResourceClass, options?: IJsonApiResourceRouteOptions): MethodDecorator =>
  applyDecorators(
    Get(buildJsonApiResourcePath(entity, options)),
    operationMetadata('fetchResource'),
    ...documentOperation(entity, 'fetchResource', buildJsonApiResourcePath(entity, options)),
    documentAcceptHeader(),
    ...resourceResponses(entity, { notFound: true }),
    ...commonErrorResponses(),
    ...buildJsonApiQueryParamsDecorators(entity, { isCollection: false })
  );

/**
 * @since 0.1.0
 */
export function JsonApiCreateResource(entity: ResourceClass, options?: IJsonApiCollectionRouteOptions): MethodDecorator;

export function JsonApiCreateResource(...chain: JsonApiRouteChainItem[]): MethodDecorator;

export function JsonApiCreateResource(
  entityOrChain: ResourceClass | JsonApiRouteChainItem,
  optionsOrChain?: IJsonApiCollectionRouteOptions | JsonApiRouteChainItem,
  ...restChain: JsonApiRouteChainItem[]
): MethodDecorator {
  const chain = normalizeRouteChain(entityOrChain, optionsOrChain, restChain);

  const path = chain
    ? buildJsonApiRouteFromChain(chain, { terminal: 'collection' })
    : buildJsonApiCollectionPath(
        entityOrChain as ResourceClass,
        optionsOrChain as IJsonApiCollectionRouteOptions | undefined
      );

  const entity = resolveChainEntity(entityOrChain, optionsOrChain, restChain);

  return applyDecorators(
    Post(path),
    operationMetadata('create'),
    ...documentOperation(entity, 'create', path, chain),
    documentAcceptHeader(),
    documentPreferHeader('representation'),
    documentMinimalResponse(),
    ...resourceResponses(entity, { created: true }),
    ...commonErrorResponses(),
    ...buildJsonApiQueryParamsDecorators(entity, { isCollection: false })
  );
}

/**
 * @since 0.1.0
 */
export const JsonApiUpdateResource = (entity: ResourceClass, options?: IJsonApiResourceRouteOptions): MethodDecorator =>
  applyDecorators(
    Patch(buildJsonApiResourcePath(entity, options)),
    operationMetadata('update'),
    ...documentOperation(entity, 'update', buildJsonApiResourcePath(entity, options)),
    documentAcceptHeader(),
    documentPreferHeader('representation'),
    documentMinimalResponse(),
    ...resourceResponses(entity, { notFound: true }),
    ...commonErrorResponses(),
    ...buildJsonApiQueryParamsDecorators(entity, { isCollection: false })
  );

/**
 * @since 0.1.0
 */
export const JsonApiDeleteResource = (
  entity: ResourceClass,
  options?: IJsonApiResourceRouteOptions
): MethodDecorator => {
  const path = buildJsonApiResourcePath(entity, options);

  return applyDecorators(
    Delete(path),
    operationMetadata('delete'),
    ...documentOperation(entity, 'delete', path),
    documentAcceptHeader(),
    documentPreferHeader('minimal'),
    ApiQuery({
      name: 'forceDelete',
      required: false,
      description: 'Performs a hard delete when true. By default, resources are soft-deleted when supported.',
      schema: { type: 'boolean', default: false },
    }),
    ApiNoContentResponse({ description: 'Deleted.' }),
    ...resourceResponses(entity, {
      okDescription:
        'The deleted resource — returned only when the request carries `Prefer: return=representation` and the ' +
        'endpoint provides it.',
    }),
    // Only an addressed resource (`:id` in the path) can be missing — alias
    // routes (`paramName: null`) resolve the resource server-side.
    ...(PARAM_PATTERN.test(path)
      ? [
          ApiNotFoundResponse({
            description: 'No resource matches the request.',
            content: { [JSON_API_MEDIA_TYPE]: { schema: jsonApiErrorsResponseReference() } },
          }),
        ]
      : []),
    ...commonErrorResponses()
  );
};

/**
 * @since 0.1.0
 */
export const JsonApiRestoreResource = (
  entity: ResourceClass,
  options?: IJsonApiResourceRouteOptions
): MethodDecorator =>
  applyDecorators(
    Post(buildJsonApiResourcePath(entity, options)),
    operationMetadata('restore'),
    ...documentOperation(entity, 'restore', buildJsonApiResourcePath(entity, options)),
    documentAcceptHeader(),
    documentPreferHeader('minimal'),
    ApiNoContentResponse({ description: 'Restored.' }),
    ...resourceResponses(entity, {
      okDescription:
        'The restored resource — returned only when the request carries `Prefer: return=representation` and the ' +
        'endpoint provides it.',
    }),
    ...commonErrorResponses(),
    ...buildJsonApiQueryParamsDecorators(entity, { isCollection: false })
  );

/**
 * @since 0.1.0
 */
export const JsonApiFetchToManyRelationship = (
  entity: ResourceClass,
  relationshipName: string,
  _relatedEntity: ResourceClass,
  options?: IJsonApiResourceRouteOptions
): MethodDecorator =>
  applyDecorators(
    Get(buildJsonApiRelationshipPath(entity, relationshipName, options)),
    SetMetadata(JSON_API_RAW_RESPONSE_METADATA, true),
    operationMetadata('fetchRelationship')
  );

/**
 * @since 0.1.0
 */
export const JsonApiReplaceToManyRelationship = (
  entity: ResourceClass,
  relationshipName: string,
  _relatedEntity: ResourceClass,
  options?: IJsonApiResourceRouteOptions
): MethodDecorator =>
  applyDecorators(
    Patch(buildJsonApiRelationshipPath(entity, relationshipName, options)),
    operationMetadata('replaceRelationship')
  );

/**
 * @since 0.1.0
 */
export const JsonApiAddToManyRelationship = (
  entity: ResourceClass,
  relationshipName: string,
  _relatedEntity: ResourceClass,
  options?: IJsonApiResourceRouteOptions
): MethodDecorator =>
  applyDecorators(
    Post(buildJsonApiRelationshipPath(entity, relationshipName, options)),
    operationMetadata('addRelationship')
  );

/**
 * @since 0.1.0
 */
export const JsonApiRemoveToManyRelationship = (
  entity: ResourceClass,
  relationshipName: string,
  _relatedEntity: ResourceClass,
  options?: IJsonApiResourceRouteOptions
): MethodDecorator =>
  applyDecorators(
    Delete(buildJsonApiRelationshipPath(entity, relationshipName, options)),
    operationMetadata('removeRelationship')
  );
