import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type NestInterceptor,
  Optional,
} from '@nestjs/common';
import { ApplicationConfig, Reflector } from '@nestjs/core';
import { type ClassTransformOptions, instanceToPlain } from 'class-transformer';
import { type Observable, of } from 'rxjs';
import { mergeMap } from 'rxjs/operators';

import type {
  ClassType,
  EntityResource,
  IJsonApiError,
  IJsonApiMultipleResponse,
  IJsonApiRelationships,
  IJsonApiResourceData,
  IJsonApiResourceRelationshipData,
  IJsonApiSingleResponse,
  IMultipleEntityResource,
  ISingleEntityResource,
  JsonApiResponse,
  ResourceClass,
} from '@elegantech/json-api-core';

import {
  JSON_API_MEDIA_TYPE,
  JSON_API_OPERATION_METADATA,
  JSON_API_RAW_RESPONSE_METADATA,
  JSON_API_VERSION_DEFAULT,
} from '#/constants.js';
import { JsonApiResource, type JsonApiResourceMetadata } from '#/decorators/json-api-resource.decorator.js';
import {
  getEntityRelationKeys,
  getEntityRelationsMetadata,
  isTypeOrmEntityClass,
} from '#/entity/entity-introspection.js';
import { getRelationIdMirrorMap, getRelationTargetMap, getToOneLinkageKey } from '#/entity/entity-metadata.js';
import { readProducedMediaType } from '#/guards/produces.guard.js';
import { type IJsonApiModuleOptions, JSON_API_MODULE_OPTIONS } from '#/json-api-module-options.js';
import { resolveJsonApiFieldAccess } from '#/utils/json-api-field-access.js';
import { sendWithoutCharset } from '#/utils/send-without-charset.js';
import { includesJsonApiMediaType } from '#/validators/includes-json-api-media-type.decorator.js';

/**
 * The request as the interceptor reads it: Node's own, plus the `query` object the HTTP adapter parses.
 */
type JsonApiRequest = IncomingMessage & { query?: Record<string, unknown> };

/**
 * The paths of `include` as a tree: `author,comments.author` is `author` and `comments → author`.
 */
type IncludeTree = Map<string, IncludeTree>;

/**
 * The bracketed parameter families this package reads. A query parser that nests brackets (`qs`, Express's `extended`)
 * never leaves one of them as a top-level key, so `page[number]` arriving as one means the application set none up.
 */
const BRACKETED_PARAMETERS = ['fields', 'filter', 'page'] as const;

const findFlatBracketedParameter = (query: Record<string, unknown> | undefined): string | undefined =>
  Object.keys(query ?? {}).find((key) => BRACKETED_PARAMETERS.some((family) => key.startsWith(`${family}[`)));

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isMultipleEntityResource = (value: unknown): value is IMultipleEntityResource =>
  isPlainRecord(value) && 'data' in value && 'meta' in value && Array.isArray((value as { data: unknown }).data);

const isSingleEntityResource = (value: unknown): value is ISingleEntityResource =>
  isPlainRecord(value) && 'data' in value && 'meta' in value && isPlainRecord((value as { data: unknown }).data);

/**
 * `page[number]` as a query key, whether the client sent the brackets literally or percent-encoded.
 */
const PAGE_NUMBER_KEY = /^page(?:\[|%5B)number(?:\]|%5D)$/iu;

/**
 * The request URL pointing at another page: every other query param stays as the client sent it (filters, `page[size]`,
 * `sort`, …) and `page[number]` is replaced. The request URL already carries its own query string, so the page cannot
 * simply be appended with a second `?`.
 */
const pageLink = (url: string, page: number): string => {
  const separator = url.indexOf('?');

  const path = separator === -1 ? url : url.slice(0, separator);

  const query = separator === -1 ? '' : url.slice(separator + 1);

  const kept = query.split('&').filter((part) => part !== '' && !PAGE_NUMBER_KEY.test(part.split('=', 1)[0] ?? ''));

  return `${path}?${[...kept, `page[number]=${String(page)}`].join('&')}`;
};

const isEntityLike = (value: unknown): value is EntityResource => {
  if (!isPlainRecord(value)) {
    return false;
  }

  return 'id' in value && (typeof value.id === 'string' || typeof value.id === 'number');
};

const isJsonApiDocument = (value: unknown): value is JsonApiResponse => {
  if (!isPlainRecord(value)) {
    return false;
  }

  if ('errors' in value && Array.isArray(value.errors)) {
    return true;
  }

  if (!('data' in value)) {
    return false;
  }

  const data = value.data;

  if (data === null) {
    return true;
  }

  if (Array.isArray(data)) {
    return data.every((item) => isPlainRecord(item) && 'type' in item && 'id' in item);
  }

  return isPlainRecord(data) && 'type' in data && 'id' in data;
};

/**
 * `readable` memo, per resource class and property name.
 *
 * Property, not attribute: relationships consult the same permission, so one memo serves both. Serialization is the hot
 * path — this runs for every resource object of every response — while `readable` depends only on metadata fixed at
 * class-decoration time. Resolving it is not free (`resolveJsonApiFieldAccess` scans TypeORM's metadata-args storage
 * and reads `Reflect` metadata), so it is resolved once per class + property and reused. Keyed by class rather than
 * pre-computed as a set of hidden keys, because the serialized attribute keys are the exact candidates and enumerating
 * a class' declared fields up front is not possible for a plain, non-entity resource.
 *
 * A `WeakMap` so a class that becomes garbage (runtime-generated resources, per-test classes) takes its memo with it.
 */
const readablePropertyMemo = new WeakMap<ResourceClass, Map<string, boolean>>();

const incompatibleResponseError = new HttpException(
  {
    errors: [
      {
        code: 'INCOMPATIBLE_RESPONSE_STRUCTURE',
        status: '500',
        detail: 'Unable to format the response data.',
      } satisfies IJsonApiError,
    ],
  },
  HttpStatus.INTERNAL_SERVER_ERROR
);

/**
 * @since 0.1.0
 */
@Injectable()
export class JsonApiInterceptor implements NestInterceptor {
  #keepsUnnamedRelationships: boolean | undefined;

  // Explicit `@Inject` keeps DI working even if `Reflector` were ever demoted
  // to a type-only import (a type-only import erases the class from the
  // emitted `design:paramtypes`, degrading the token to `Function`).
  //
  // The other two are optional: an interceptor created by hand, or used without `JsonApiModule`, gets the defaults.
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Optional() @Inject(JSON_API_MODULE_OPTIONS) private readonly options?: IJsonApiModuleOptions,
    @Optional() @Inject(ApplicationConfig) private readonly applicationConfig?: ApplicationConfig
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const producedMediaType = readProducedMediaType(this.reflector, context);

    // A route that declared another media type with `@Produces()` is never formatted, whatever the client asks for.
    if (producedMediaType !== undefined && !includesJsonApiMediaType(producedMediaType)) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<JsonApiRequest>();

    const response = context.switchToHttp().getResponse<ServerResponse>();

    const method = (request.method ?? '').toUpperCase();

    const url = request.url ?? '';

    const preferHeader = request.headers['prefer'];

    const prefer = Array.isArray(preferHeader) ? preferHeader.join(',') : (preferHeader ?? '');

    const prefersMinimal = prefer.toLowerCase().includes('return=minimal');

    const prefersRepresentation = prefer.toLowerCase().includes('return=representation');

    const operation = this.reflector.getAllAndOverride<string | undefined>(JSON_API_OPERATION_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);

    const isRestore = operation === 'restore';

    const isDeleteLike = method === 'DELETE' || isRestore;

    const defaultMinimal = isDeleteLike && !prefersRepresentation;

    // A fetch answers with a document, whatever the client prefers: `Prefer: return=` is about what a write returns.
    const isFetch = method === 'GET' || method === 'HEAD';

    const shouldReturnMinimal = !isFetch && (prefersMinimal || defaultMinimal);

    const acceptsJsonApi = includesJsonApiMediaType(request.headers.accept ?? '');

    const isJsonApiContentType = includesJsonApiMediaType(request.headers['content-type'] ?? '');

    if (!(acceptsJsonApi || isJsonApiContentType)) {
      return next.handle();
    }

    const flatParameter = findFlatBracketedParameter(request.query);

    // The application is misconfigured, the request is not malformed: a plain `Error` answers 500 and reaches the log.
    // Left alone, validation would refuse the parameter as unknown (422), and a route that validates no query would
    // silently ignore `fields`. Interceptors run before pipes, so this check comes first either way.
    if (flatParameter !== undefined) {
      throw new Error(
        `Query parameter '${flatParameter}' reached JsonApiInterceptor as a flat key: the application's query parser ` +
          `does not nest bracketed parameters. Set one up when bootstrapping the application, e.g. ` +
          `app.set('query parser', 'extended') on Express.`
      );
    }

    const requestedFields = this.getRequestedFields(request);

    const requestedInclude = this.getRequestedInclude(request);

    // Opaque localization context (locale(s) + gender) set upstream by the app;
    // forwarded into class-transformer so localized projections resolve.
    const localization = this.readLocalization(request);

    return next.handle().pipe(
      mergeMap((data: unknown) => {
        // A fetch that finds no resource is a success with `null` as its primary data, such as the related resource
        // of an empty to-one relationship. Already a document, so the step below labels it and lets it through.
        if (!data && isFetch) {
          return of({
            jsonapi: { version: JSON_API_VERSION_DEFAULT },
            data: null,
            links: { self: url },
            ...(requestedInclude && { included: [] }),
          });
        }

        if (!data || shouldReturnMinimal) {
          response.statusCode = HttpStatus.NO_CONTENT;

          return of(null);
        }

        return of(data);
      }),
      mergeMap((data: unknown): Observable<unknown> => {
        if (!isPlainRecord(data)) {
          return of(data);
        }

        // Whatever follows is sent as JSON:API, with the media type alone.
        sendWithoutCharset(response);

        const hasRawJsonApiResponse = this.reflector.getAllAndOverride<boolean>(JSON_API_RAW_RESPONSE_METADATA, [
          context.getHandler(),
          context.getClass(),
        ]);

        if (hasRawJsonApiResponse) {
          response.setHeader('content-type', JSON_API_MEDIA_TYPE);

          return of(data);
        }

        if (isJsonApiDocument(data)) {
          response.setHeader('content-type', JSON_API_MEDIA_TYPE);

          return of(data);
        }

        const existingContentType = response.getHeader('content-type');

        if (typeof existingContentType === 'string' && includesJsonApiMediaType(existingContentType)) {
          return of(data);
        }

        response.setHeader('content-type', JSON_API_MEDIA_TYPE);

        if (isEntityLike(data) && this.hasResourceMetadata(data)) {
          return of(this.transformSingle(data, url, requestedFields, requestedInclude, localization));
        }

        if (isMultipleEntityResource(data)) {
          return of(
            this.transformCollection(data.data, data.meta, url, requestedFields, requestedInclude, localization)
          );
        }

        if (isSingleEntityResource(data)) {
          const envelope = this.transformSingle(data.data, url, requestedFields, requestedInclude, localization);

          if (data.meta && Object.keys(data.meta).length > 0) {
            envelope.meta = data.meta;
          }

          return of(envelope);
        }

        throw incompatibleResponseError;
      })
    );
  }

  private hasResourceMetadata(value: object): boolean {
    return this.getResourceMetadata(value) !== undefined;
  }

  /**
   * Reads the request's localization context (set upstream by the app); opaque to this lib.
   */
  private readLocalization(request: JsonApiRequest): unknown {
    const source: unknown = request;

    return isPlainRecord(source) ? source['localization'] : undefined;
  }

  /**
   * Wraps the (opaque) localization context as a class-transformer `context` option.
   */
  private transformOptions(localization: unknown): ClassTransformOptions & { context: unknown } {
    return { context: localization };
  }

  private getResourceMetadata(value: object): JsonApiResourceMetadata | undefined {
    return this.reflector.get(JsonApiResource, value.constructor);
  }

  private getResourceType(resource: object): string {
    return this.getResourceMetadata(resource)?.resourceType ?? resource.constructor.name.toLowerCase();
  }

  /**
   * A memoized `readable` predicate for one resource class — see {@link readablePropertyMemo}. Answers for attributes
   * and relation properties alike; both are fields of the resource and both consult `readable`.
   */
  private readablePropertyCache(resourceClass: ResourceClass): (property: string) => boolean {
    const cached = readablePropertyMemo.get(resourceClass);

    const memo = cached ?? new Map<string, boolean>();

    if (!cached) {
      readablePropertyMemo.set(resourceClass, memo);
    }

    return (property: string): boolean => {
      const known = memo.get(property);

      if (known !== undefined) {
        return known;
      }

      const { readable } = resolveJsonApiFieldAccess(resourceClass, property);

      memo.set(property, readable);

      return readable;
    };
  }

  /**
   * Relation property names declared on the resource's entity (`[]` for non-entity resources).
   */
  private relationPropertyKeys(resource: object): string[] {
    const constructor = resource.constructor as ResourceClass;

    return isTypeOrmEntityClass(constructor) ? getEntityRelationKeys(constructor) : [];
  }

  /**
   * Whether `legacySparseFieldsets` is on. `JsonApiModule` and `JsonApiModule.forRoot()` are two modules to Nest, each
   * with its interceptor, and the one that runs last formats the response: the plain import has no options, so it does
   * not turn off what `forRoot()` turned on. Read once, because the global interceptors are settled before any
   * request.
   */
  private keepsUnnamedRelationships(): boolean {
    this.#keepsUnnamedRelationships ??=
      this.options?.legacySparseFieldsets === true ||
      (this.applicationConfig?.getGlobalInterceptors() ?? []).some(
        (interceptor) =>
          interceptor instanceof JsonApiInterceptor && interceptor.options?.legacySparseFieldsets === true
      );

    return this.#keepsUnnamedRelationships;
  }

  /**
   * Parses `?fields[type]=a,b` into `{ type: ['a', 'b'] }`; `undefined` when absent.
   */
  private getRequestedFields(request: JsonApiRequest): Record<string, string[]> | undefined {
    const raw = request.query?.['fields'];

    if (!isPlainRecord(raw)) {
      return undefined;
    }

    const result: Record<string, string[]> = {};

    for (const [type, value] of Object.entries(raw)) {
      if (typeof value === 'string') {
        result[type] = value
          .split(',')
          .map((field) => field.trim())
          .filter(Boolean);
      } else if (Array.isArray(value)) {
        result[type] = value.filter((field): field is string => typeof field === 'string').map((field) => field.trim());
      }
    }

    return Object.keys(result).length > 0 ? result : undefined;
  }

  /**
   * Parses `?include=a,b.c` into a tree; `undefined` when the request has no `include`, which is not the same as an
   * empty one: a client that sends the parameter gets what it names and nothing else.
   */
  private getRequestedInclude(request: JsonApiRequest): IncludeTree | undefined {
    const query = request.query;

    if (!query || !('include' in query)) {
      return undefined;
    }

    const raw = query['include'];

    const tree: IncludeTree = new Map();

    for (const value of Array.isArray(raw) ? raw : [raw]) {
      if (typeof value !== 'string') {
        continue;
      }

      for (const path of value.split(',')) {
        let branch = tree;

        for (const segment of path.split('.')) {
          const name = segment.trim();

          if (!name) {
            continue;
          }

          const next: IncludeTree = branch.get(name) ?? new Map();

          branch.set(name, next);

          branch = next;
        }
      }
    }

    return tree;
  }

  /**
   * Restricts the attributes or the relationships of a resource to the sparse fieldset requested for its type.
   */
  private applySparseFields<TValue>(
    fields: Record<string, TValue>,
    resourceType: string,
    requestedFields: Record<string, string[]> | undefined
  ): Record<string, TValue> {
    const allowed = requestedFields?.[resourceType];

    if (!allowed) {
      return fields;
    }

    const allowedSet = new Set(allowed);

    return Object.fromEntries(Object.entries(fields).filter(([key]) => allowedSet.has(key)));
  }

  /**
   * Builds the `{ type, id, attributes?, relationships? }` resource object for one entity.
   */
  private buildResourceData(
    resource: EntityResource,
    requestedFields: Record<string, string[]> | undefined,
    localization: unknown
  ): IJsonApiResourceData {
    const plain = instanceToPlain(resource, this.transformOptions(localization));

    const { id: serializedId, ...attributes } = plain;

    const relationships = this.extractRelationships(resource) ?? {};

    // Strip relation plumbing from attributes:
    //  - every relation property (surfaced as a JSON:API relationship, or — for a
    //    non-resource target — hidden so it never leaks as a nested object);
    //  - the `@RelationId` FK mirror column of each relation surfaced as a
    //    relationship — its id is exposed canonically as relationship linkage,
    //    never as an attribute. The mirror's exact column is read from the
    //    declared `@RelationId` metadata (no column-name guessing).
    const relationIdMirrors = this.relationIdMirrors(resource);

    for (const key of this.relationPropertyKeys(resource)) {
      delete attributes[key];
    }

    for (const relation of Object.keys(relationships)) {
      const mirror = relationIdMirrors.get(relation);

      if (mirror !== undefined) {
        delete attributes[mirror];
      }
    }

    // Honour the resolved field access: an unreadable attribute is never serialised.
    // That is the per-property `@JsonApiResourceField({ hidden: true })` and the
    // resource-level `fieldsExclude` at once — the resolver folds the latter into
    // `readable`, so both forms go through one check.
    const isReadable = this.readablePropertyCache(resource.constructor as ResourceClass);

    for (const key of Object.keys(attributes)) {
      if (!isReadable(key)) {
        delete attributes[key];
      }
    }

    const type = this.getResourceType(resource);

    const sparseAttributes = this.applySparseFields(attributes, type, requestedFields);

    const sparseRelationships = this.applySparseRelationships(relationships, type, requestedFields);

    const data: IJsonApiResourceData = {
      type,
      id: String(serializedId ?? resource.id),
    };

    if (Object.keys(sparseAttributes).length > 0) {
      data.attributes = sparseAttributes;
    }

    if (Object.keys(sparseRelationships).length > 0) {
      data.relationships = sparseRelationships;
    }

    return data;
  }

  /**
   * A relationship is a field as much as an attribute is, so the fieldset leaves it out too. What it names decides
   * nothing about `included`: the specification exempts a relationship left out this way from full linkage.
   */
  private applySparseRelationships(
    relationships: IJsonApiRelationships,
    resourceType: string,
    requestedFields: Record<string, string[]> | undefined
  ): IJsonApiRelationships {
    return this.keepsUnnamedRelationships()
      ? relationships
      : this.applySparseFields(relationships, resourceType, requestedFields);
  }

  /**
   * Builds every resource object of a document: the primary data, and the related resources that go in `included`.
   *
   * With an `include`, `included` follows its paths and nothing else: a relation loaded by other means, such as an
   * eager one, is not walked. A resource can be reached more than once, by two paths or because a path returns to the
   * primary data, and each entity loaded for it carries the relations of its own path alone. So its resource object
   * takes the relationships of all of them, and the rest of each path is walked from every one: otherwise what hangs
   * from the second would be missing, or included with nothing that links to it.
   *
   * Without an `include`, every loaded relation is walked, which serves the eager ones by default. A resource is then
   * walked once: nothing else stops a graph built by hand that returns to itself.
   *
   * `included` is `undefined` when the request has no `include` and nothing was loaded, and an array otherwise: a
   * client that sends `include` gets the member even when it is empty.
   */
  private buildResources(
    primary: EntityResource[],
    requestedFields: Record<string, string[]> | undefined,
    requestedInclude: IncludeTree | undefined,
    localization: unknown
  ): { data: IJsonApiResourceData[]; included: IJsonApiResourceData[] | undefined } {
    const known = new Map<string, IJsonApiResourceData>();

    const included: IJsonApiResourceData[] = [];

    const data = primary.map((resource) => {
      const resourceData = this.buildResourceData(resource, requestedFields, localization);

      // The primary data is known from the start, so a relation that links back to it (e.g. `sessions.identity.user`
      // returning to the root user) is not duplicated in `included` — its linkage already lives on the relationship.
      known.set(`${resourceData.type}:${resourceData.id}`, resourceData);

      return resourceData;
    });

    const walk = (resource: EntityResource, paths: IncludeTree | undefined): void => {
      const isReadable = this.readablePropertyCache(resource.constructor as ResourceClass);

      const record = resource as Record<string, unknown>;

      const branches: Array<[property: string, rest: IncludeTree | undefined]> = paths
        ? [...paths]
        : Object.keys(record).map((property) => [property, undefined]);

      for (const [property, rest] of branches) {
        // By property, not by value: an unreadable relation contributes nothing to the
        // compound document either. Without this an eagerly loaded hidden relation would
        // ship its full resource object in `included` while publishing no linkage at all.
        if (!isReadable(property)) {
          continue;
        }

        const value = record[property];

        for (const related of Array.isArray(value) ? value : [value]) {
          if (!this.isRelationshipValue(related)) {
            continue;
          }

          const type = this.getResourceType(related);

          const key = `${type}:${String(related.id)}`;

          const seen = known.get(key);

          if (!seen) {
            const relatedData = this.buildResourceData(related, requestedFields, localization);

            known.set(key, relatedData);

            included.push(relatedData);
          } else if (paths) {
            const relationships = this.applySparseRelationships(
              this.extractRelationships(related) ?? {},
              type,
              requestedFields
            );

            if (Object.keys(relationships).length > 0) {
              seen.relationships = { ...relationships, ...seen.relationships };
            }
          } else {
            continue;
          }

          walk(related, rest);
        }
      }
    };

    for (const resource of primary) {
      walk(resource, requestedInclude);
    }

    return { data, included: requestedInclude || included.length > 0 ? included : undefined };
  }

  private transformSingle(
    resource: EntityResource,
    url: string,
    requestedFields: Record<string, string[]> | undefined,
    requestedInclude: IncludeTree | undefined,
    localization: unknown
  ): IJsonApiSingleResponse {
    const { data, included } = this.buildResources([resource], requestedFields, requestedInclude, localization);

    const response: IJsonApiSingleResponse = {
      jsonapi: { version: JSON_API_VERSION_DEFAULT },
      data: data[0],
      links: { self: url },
    };

    if (included) {
      response.included = included;
    }

    return response;
  }

  private transformCollection(
    collection: EntityResource[],
    meta: Record<string, unknown>,
    url: string,
    requestedFields: Record<string, string[]> | undefined,
    requestedInclude: IncludeTree | undefined,
    localization: unknown
  ): IJsonApiMultipleResponse {
    const { data, included } = this.buildResources(collection, requestedFields, requestedInclude, localization);

    const currentPage = typeof meta.currentPage === 'number' ? meta.currentPage : 1;

    // An open-ended page (`IOpenEndedPageMetadata`) knows whether a next page exists but not how many there are, so it
    // gets no `last` link.
    const isOpenEnded = typeof meta.totalPages !== 'number' && typeof meta.hasNextPage === 'boolean';

    const totalPages = typeof meta.totalPages === 'number' ? meta.totalPages : 0;

    const hasNextPage = isOpenEnded ? meta.hasNextPage === true : currentPage < totalPages;

    const response: IJsonApiMultipleResponse = {
      jsonapi: { version: JSON_API_VERSION_DEFAULT },
      data,
      links: {
        self: url,
        first: pageLink(url, 1),
        ...(isOpenEnded ? {} : { last: pageLink(url, totalPages) }),
        prev: currentPage > 1 ? pageLink(url, currentPage - 1) : null,
        next: hasNextPage ? pageLink(url, currentPage + 1) : null,
      },
      meta,
    };

    if (included) {
      response.included = included;
    }

    return response;
  }

  /**
   * Builds the `relationships` object as JSON:API resource linkage (`{ data: { type, id } }`), derived from the
   * entity's relation metadata — independent of `?include`. A to-one link comes from the loaded relation's id or, when
   * only the foreign key is present, the `<relation>Id` mirror column (so e.g. an `identity` exposes
   * `relationships.user` from `userId` without the user being loaded). A to-many link enumerates the loaded collection;
   * an unloaded collection can't list its ids, so it is omitted. Relations whose target isn't a JSON:API resource are
   * skipped (no `type`).
   */
  private extractRelationships(resource: EntityResource): IJsonApiRelationships | undefined {
    const entityClass = this.entityClassOf(resource);

    if (!entityClass) {
      return undefined;
    }

    const targets = getRelationTargetMap(entityClass);

    const record = resource as Record<string, unknown>;

    const relationships: IJsonApiRelationships = {};

    const isReadable = this.readablePropertyCache(resource.constructor as ResourceClass);

    for (const { propertyName, relationType } of getEntityRelationsMetadata(entityClass)) {
      // A relation declared unreadable publishes no linkage, exactly as an unreadable
      // attribute serializes no value. The query layer refuses to `?include` it, so it
      // is normally not even loaded; this is what holds when something else loads it
      // anyway — an eager relation, or a service running its own query.
      if (!isReadable(propertyName)) {
        continue;
      }

      const target = targets.get(propertyName);

      if (!target) {
        continue;
      }

      const targetType: string | undefined = this.reflector.get(JsonApiResource, target)?.resourceType;

      if (!targetType) {
        continue;
      }

      const value = record[propertyName];

      if (relationType === 'one-to-many' || relationType === 'many-to-many') {
        if (!Array.isArray(value)) {
          continue;
        }

        const items = value.filter((item): item is EntityResource => isEntityLike(item));

        if (items.length !== value.length) {
          continue;
        }

        relationships[propertyName] = {
          data: items.map((item): IJsonApiResourceRelationshipData => ({ type: targetType, id: String(item.id) })),
        };

        continue;
      }

      if (isEntityLike(value)) {
        relationships[propertyName] = { data: { type: targetType, id: String(value.id) } };

        continue;
      }

      // Loaded and empty: TypeORM leaves `null` where a join found no row, and nothing where it did not look.
      if (value === null) {
        relationships[propertyName] = { data: null };

        continue;
      }

      const fkId = record[getToOneLinkageKey(propertyName)];

      if (fkId === null) {
        relationships[propertyName] = { data: null };
      } else if (typeof fkId === 'string' || typeof fkId === 'number') {
        relationships[propertyName] = { data: { type: targetType, id: String(fkId) } };
      }
    }

    return Object.keys(relationships).length > 0 ? relationships : undefined;
  }

  /**
   * The resource's entity class when TypeORM's metadata storage knows it, else `undefined`.
   */
  private entityClassOf(resource: object): ClassType<object> | undefined {
    const constructor = resource.constructor as ResourceClass;

    return isTypeOrmEntityClass(constructor) ? constructor : undefined;
  }

  /**
   * Maps each relation to its `@RelationId` FK mirror column (empty for non-entity resources).
   */
  private relationIdMirrors(resource: object): Map<string, string> {
    const entityClass = this.entityClassOf(resource);

    return entityClass ? getRelationIdMirrorMap(entityClass) : new Map<string, string>();
  }

  /**
   * True when a loaded value is an entity carrying `@JsonApiResource` metadata (eligible for `included`).
   */
  private isRelationshipValue(value: unknown): value is EntityResource {
    if (!isEntityLike(value)) {
      return false;
    }

    return this.getResourceMetadata(value) !== undefined;
  }
}
