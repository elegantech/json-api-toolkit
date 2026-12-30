import type { RelationMetadata } from 'typeorm/metadata/RelationMetadata.js';

import { BadRequestException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  type DeepPartial,
  type EntityManager,
  EntityNotFoundError,
  type FindManyOptions,
  type FindOptionsWhere,
  type ObjectLiteral,
} from 'typeorm';

import type { JsonApiQueryParamsDto, JsonApiSingleQueryParamsDto } from '#/dto/json-api-query-params.dto.js';
import type { JsonApiResourceIdentifierDto } from '#/dto/json-api.common.js';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';
import { JSON_API_ERROR_CODES } from '#/errors/json-api-error-codes.js';
import { JsonApiHttpException } from '#/errors/json-api-http.exception.js';
import { buildFindManyOptions, buildFindOneOptions } from '#/query/json-api-query-params-to-typeorm.js';
import { andScopes, type RowScope, scopeWhere } from '#/query/scope-where.js';
import { assertResolvableId } from '#/utils/assert-resolvable-id.js';
import { findIdDefect } from '#/utils/find-id-defect.js';
import {
  buildMeta,
  type ClassType,
  DEFAULT_PAGE_SIZE,
  extractWithDeletedFilter,
  type IFindAllResponse,
  type IJsonApiResourceData,
  type IJsonApiResourceRelationshipData,
  type JsonApiResourceMetadata,
  type ResourceClass,
} from '@elegantech/json-api-core';

import {
  findMissingReferences,
  type IRelatedReference,
  isRefusedLink,
  isRelationshipLinkage,
  linkageReferences,
  relationshipsReferences,
  uncheckedReferences,
} from './related-resources.js';
import { linkToManyMembers } from './to-many-members.js';

const reflector = new Reflector();

/**
 * The `404` of a document that links to resources that do not exist, with one error for each.
 */
const buildMissingReferencesError = (
  missing: readonly IRelatedReference[],
  options?: { cause: unknown }
): JsonApiHttpException =>
  new JsonApiHttpException(
    missing.map(({ relationshipName, id, pointer }) => ({
      status: String(HttpStatus.NOT_FOUND),
      code: JSON_API_ERROR_CODES.RELATED_RESOURCE_NOT_FOUND,
      detail: `Relationship "${relationshipName}" names a resource that does not exist: '${id}'.`,
      source: { pointer },
    })),
    HttpStatus.NOT_FOUND,
    options
  );

/**
 * @since 0.1.0
 */
export interface IServiceOperationOptions {
  queryParams?: JsonApiQueryParamsDto | JsonApiSingleQueryParamsDto;
  /**
   * The rows the caller may reach, as a TypeORM `where` (a list is several of which one must hold). It is AND-ed into
   * every operation that resolves rows — the collection, a fetch by id, an update, a delete, a restore — so a row
   * outside it reads as absent (`404`) rather than as forbidden, and a listing cannot show what a single read would
   * hide. Built from the caller's permission rules, never from the client's filter; `undefined` means every row.
   */
  scope?: RowScope | undefined;
}

/**
 * @since 0.1.0
 */
export interface IServiceOperationBodyData<TAttributes = Record<string, unknown>> extends Omit<
  IJsonApiResourceData<Record<string, unknown>>,
  'attributes' | 'id'
> {
  /**
   * Required on update and relationship operations. `create` refuses it: the server assigns ids.
   */
  id?: string;
  attributes?: TAttributes;
}

/**
 * @since 0.1.0
 */
export interface IServiceOperationBody<TAttributes = Record<string, unknown>> {
  data: IServiceOperationBodyData<TAttributes>;
}

/**
 * @since 0.1.0
 */
export interface IDeleteServiceOperationOptions extends IServiceOperationOptions {
  forceDelete?: boolean;
}

/**
 * A to-many relationship the request asked to replace. It runs **after** the row's `UPDATE`: a junction table (or the
 * child's FK) is a separate statement, so it can't ride along with the entity's own columns.
 */
interface IToManyRelationshipWrite {
  relationshipName: string;
  ids: string[];
}

const assignAttribute = <TEntity extends object, TKey extends keyof TEntity>(
  entity: TEntity,
  key: TKey,
  value: TEntity[TKey]
): void => {
  entity[key] = value;
};

const assignRelation = <TEntity extends object>(entity: TEntity, key: string, value: unknown): void => {
  (entity as Record<string, unknown>)[key] = value;
};

/**
 * Abstract Data-Mapper JSON:API service.
 *
 * Subclasses bind a TypeORM `EntityManager` and an entity class carrying `@JsonApiResource()` — no base entity class is
 * required. All persistence goes through the manager — never via Active-Record statics — and metadata comes from the
 * standalone introspection helpers (`#/entity`) or from `this.entityManager.connection.getMetadata(this.entityClass)`
 * when a runtime `EntityMetadata` is needed.
 *
 * Permission policy is exposed via the `beforeCreate` / `beforeUpdate` / `beforeDelete` / `beforeRestore` async hooks
 * (no-ops by default). Auth concerns layer on top via Nest guards rather than inside this base.
 *
 * @since 0.1.0
 */
export abstract class CrudServiceBase<TEntity extends ObjectLiteral> {
  public readonly entityMetadata: JsonApiResourceMetadata;

  protected constructor(
    protected readonly entityManager: EntityManager,
    protected readonly entityClass: ClassType<TEntity>
  ) {
    const metadata = reflector.get(JsonApiResource, entityClass);

    if (!metadata) {
      throw new Error(`No entity metadata found. Missing @JsonApiResource() decorator on ${entityClass.name}.`);
    }

    this.entityMetadata = metadata;
  }

  protected supportsSoftDelete(): boolean {
    return Boolean(this.entityManager.connection.getMetadata(this.entityClass).deleteDateColumn);
  }

  protected get primaryKeyFieldName(): Extract<keyof TEntity, string> {
    return this.entityMetadata.idPropertyName as Extract<keyof TEntity, string>;
  }

  protected normalizeQueryParams<TParams extends JsonApiQueryParamsDto | JsonApiSingleQueryParamsDto>(
    params: TParams
  ): TParams {
    return params;
  }

  protected async beforeCreate(_entity: TEntity): Promise<void> {
    // Override in subclasses.
  }

  protected async beforeUpdate(_entity: TEntity): Promise<void> {
    // Override in subclasses.
  }

  protected async beforeDelete(_entity: TEntity, _options: { forceDelete: boolean }): Promise<void> {
    // Override in subclasses.
  }

  protected async beforeRestore(_entity: TEntity): Promise<void> {
    // Override in subclasses.
  }

  /**
   * A condition every row of the collection ({@link findAll}) must meet, whatever the client filters. It is AND-ed into
   * each branch of the filter's `where` ({@link scopeWhere}), so a client `$or` cannot reach past it, and a client
   * condition on the same field narrows it further instead of replacing it. `undefined` (the default) means no scope.
   *
   * It bounds the collection only: a resource whose collection is narrower than what an id may address (the listing
   * shows one kind of account, any account is fetchable by whoever may see it) keeps that rule where the id is
   * resolved. What bounds every operation, single-row reads included, is the caller's
   * {@link IServiceOperationOptions.scope}.
   */
  protected collectionScope(): FindOptionsWhere<TEntity> | undefined {
    return undefined;
  }

  async findAll(options: IServiceOperationOptions = {}): Promise<IFindAllResponse<TEntity>> {
    const params: JsonApiQueryParamsDto = this.normalizeQueryParams(options.queryParams ?? {});

    // `filter[withDeleted]` is a soft-delete switch, not a column filter —
    // split it out before the TypeORM conversion.
    const { filter, withDeleted } = extractWithDeletedFilter(params.filter);

    const effectiveParams: JsonApiQueryParamsDto = { ...params };

    if (filter === undefined) {
      delete effectiveParams.filter;
    } else {
      effectiveParams.filter = filter;
    }

    const findOptions: FindManyOptions<TEntity> = buildFindManyOptions(
      this.entityClass,
      effectiveParams,
      this.entityManager
    );

    const scope = andScopes(this.collectionScope(), this.callerScope(options));

    if (scope !== undefined) {
      findOptions.where = scopeWhere(findOptions.where, scope);
    }

    if (withDeleted && this.supportsSoftDelete()) {
      findOptions.withDeleted = true;
    }

    const [data, total] = await this.entityManager.findAndCount(this.entityClass, findOptions);

    return {
      data,
      meta: buildMeta(total, data.length, params.page?.size ?? DEFAULT_PAGE_SIZE, params.page?.number ?? 1),
    };
  }

  async findOne(id: string | number, options: IServiceOperationOptions = {}): Promise<TEntity> {
    this.ensureResolvableIdOrThrow(id);

    const params: JsonApiSingleQueryParamsDto = this.normalizeQueryParams(options.queryParams ?? {});

    // Same soft-delete switch as `findAll` — `filter[withDeleted]` lets a
    // member fetch resolve a soft-deleted resource.
    const { filter, withDeleted } = extractWithDeletedFilter(params.filter);

    const effectiveParams: JsonApiSingleQueryParamsDto = { ...params };

    if (filter === undefined) {
      delete effectiveParams.filter;
    } else {
      effectiveParams.filter = filter;
    }

    const findOptions = buildFindOneOptions(this.entityClass, effectiveParams, this.entityManager);

    if (withDeleted && this.supportsSoftDelete()) {
      findOptions.withDeleted = true;
    }

    return this.entityManager.findOneOrFail(this.entityClass, { ...findOptions, where: this.scopedWhere(id, options) });
  }

  /**
   * The row exists and the caller reaches it — or `EntityNotFoundError`, the `404` a fetch would answer — without
   * loading it. For a parent a route or a document names before its children are read or written under it: the answer a
   * fetch of the parent would give, at the cost of an `EXISTS`.
   */
  async assertReachable(
    id: string | number,
    options: IServiceOperationOptions & { withDeleted?: boolean } = {}
  ): Promise<void> {
    this.ensureResolvableIdOrThrow(id);

    const exists = await this.entityManager.exists(this.entityClass, {
      where: this.scopedWhere(id, options),
      ...(options.withDeleted === true && this.supportsSoftDelete() ? { withDeleted: true } : {}),
    });

    if (!exists) {
      throw new EntityNotFoundError(this.entityClass, { [this.primaryKeyFieldName]: id });
    }
  }

  async create<TAttributes>(
    body: IServiceOperationBody<TAttributes>,
    options: IServiceOperationOptions = {}
  ): Promise<TEntity> {
    this.ensureNoClientIdOrThrow(body);

    const references = relationshipsReferences(body.data.relationships);

    const result = await this.writeLinking(references, () =>
      this.entityManager.transaction(async (manager) => {
        await this.ensureLinkableOrThrow(manager, references);

        const associations = this.collectAssociations(body.data.relationships);

        const attributes: Record<string, unknown> = body.data.attributes ? { ...body.data.attributes } : {};

        const payload = { ...attributes, ...associations } as DeepPartial<TEntity>;

        const entity = manager.create(this.entityClass, payload);

        await this.beforeCreate(entity);

        return manager.save<TEntity>(entity);
      })
    );

    return this.maybeReload(result, options);
  }

  /**
   * Applies `attributes` and `relationships` to an existing resource.
   *
   * A to-one takes `{ data: null }` as "unlink"; a to-many is **replaced** by the submitted set, so `[]` clears it.
   * What an update is allowed to change is not decided here but by the write document the handler declares — see
   * `getJsonApiUpdateDto`, which is where a resource leaves out the links it fixes at creation.
   *
   * One transaction: a to-many lands in its own statement after the row's `UPDATE`, and half of a `PATCH` is not an
   * outcome worth committing.
   */
  async update<TAttributes>(
    id: string | number,
    body: IServiceOperationBody<TAttributes>,
    options: IServiceOperationOptions = {}
  ): Promise<TEntity> {
    this.ensureResolvableIdOrThrow(id);

    this.ensureSameResourceOrThrow(id, body);

    const where = this.scopedWhere(id, options);

    const references = relationshipsReferences(body.data.relationships);

    const saved = await this.writeLinking(references, () =>
      this.entityManager.transaction(async (manager) => {
        const entity = await manager.findOneByOrFail(this.entityClass, where);

        await this.ensureLinkableOrThrow(manager, references);

        if (body.data.attributes) {
          for (const [key, value] of Object.entries(body.data.attributes)) {
            if (value === undefined) {
              continue;
            }

            assignAttribute(entity, key as keyof TEntity, value as TEntity[keyof TEntity]);
          }
        }

        const toManyWrites = body.data.relationships
          ? this.applyRelationships(entity, body.data.relationships, manager)
          : [];

        await this.beforeUpdate(entity);

        const updated = await manager.save(entity);

        for (const write of toManyWrites) {
          await this.syncToManyRelationship(manager, id, write.relationshipName, write.ids);
        }

        return updated;
      })
    );

    return this.maybeReload(saved, options);
  }

  async remove(id: string | number, options: IDeleteServiceOperationOptions = {}): Promise<TEntity> {
    this.ensureResolvableIdOrThrow(id);

    const supportsSoftDelete = this.supportsSoftDelete();

    const forceDelete = options.forceDelete ?? !supportsSoftDelete;

    if (!forceDelete && !supportsSoftDelete) {
      throw new BadRequestException('Soft delete is not supported for this resource.');
    }

    const entity = await this.findOne(id, options);

    await this.beforeDelete(entity, { forceDelete });

    return this.entityManager.transaction(async (manager) => {
      await (forceDelete ? manager.remove(entity) : manager.softRemove(entity));

      return entity;
    });
  }

  async restore(id: string | number, options: IServiceOperationOptions = {}): Promise<TEntity> {
    this.ensureResolvableIdOrThrow(id);

    if (!this.supportsSoftDelete()) {
      throw new BadRequestException('Soft delete is not supported for this resource.');
    }

    const where = this.scopedWhere(id, options);

    const restored = await this.entityManager.transaction(async (manager) => {
      const entity = await manager.findOneOrFail(this.entityClass, {
        where,
        withDeleted: true,
      });

      await this.beforeRestore(entity);

      return manager.recover(entity);
    });

    return this.maybeReload(restored, options);
  }

  async fetchToManyRelationship(
    id: string | number,
    relationshipName: string
  ): Promise<{ data: IJsonApiResourceRelationshipData[] }> {
    this.ensureResolvableIdOrThrow(id);

    await this.ensureEntityExistsOrThrow(id);

    const { relationTargetMetadata } = this.getToManyRelationshipMetadataOrThrow(relationshipName);

    const related = await this.entityManager
      .createQueryBuilder()
      .relation(this.entityClass, relationshipName)
      .of(id)
      .loadMany<ObjectLiteral>();

    return {
      data: this.buildRelationshipIdentifiers(related, relationTargetMetadata),
    };
  }

  async replaceToManyRelationship(
    id: string | number,
    relationshipName: string,
    identifiers: JsonApiResourceIdentifierDto[]
  ): Promise<void> {
    this.ensureResolvableIdOrThrow(id);

    await this.ensureEntityExistsOrThrow(id);

    const requestedIds = this.ensureRelationshipIdentifiers(identifiers);

    const references = linkageReferences(relationshipName, identifiers, '/data');

    await this.ensureLinkableOrThrow(this.entityManager, references);

    await this.writeLinking(references, () =>
      this.entityManager.transaction((manager) =>
        this.syncToManyRelationship(manager, id, relationshipName, requestedIds)
      )
    );
  }

  async addToManyRelationship(
    id: string | number,
    relationshipName: string,
    identifiers: JsonApiResourceIdentifierDto[]
  ): Promise<void> {
    this.ensureResolvableIdOrThrow(id);

    await this.ensureEntityExistsOrThrow(id);

    const { relation } = this.getToManyRelationshipMetadataOrThrow(relationshipName);

    const requestedIds = this.ensureRelationshipIdentifiers(identifiers);

    const references = linkageReferences(relationshipName, identifiers, '/data');

    await this.ensureLinkableOrThrow(this.entityManager, references);

    await this.writeLinking(references, () => linkToManyMembers(this.entityManager, relation, id, requestedIds));
  }

  async removeToManyRelationship(
    id: string | number,
    relationshipName: string,
    identifiers: JsonApiResourceIdentifierDto[]
  ): Promise<void> {
    this.ensureResolvableIdOrThrow(id);

    await this.ensureEntityExistsOrThrow(id);

    const { relationTarget } = this.getToManyRelationshipMetadataOrThrow(relationshipName);

    // An id the key could not hold is not linked, so there is nothing to remove; the database would refuse the query.
    const requestedIds = this.ensureRelationshipIdentifiers(identifiers).filter(
      (memberId) => findIdDefect(relationTarget, memberId, this.entityManager) === undefined
    );

    await this.entityManager
      .createQueryBuilder()
      .relation(this.entityClass, relationshipName)
      .of(id)
      .remove(requestedIds);
  }

  /**
   * Runs a write that links to `references`, the resources the document names, and answers `404` when the database
   * refuses it because one of them does not exist, or has an id its key could not hold.
   *
   * They are looked up only then, so a write that succeeds costs no extra query. A query that fails while all of them
   * exist is not the client's doing (a hook wrote a wrong id, say): it stays the server error it is.
   */
  private async writeLinking<TResult>(
    references: readonly IRelatedReference[],
    write: () => Promise<TResult>
  ): Promise<TResult> {
    try {
      return await write();
    } catch (error) {
      if (!isRefusedLink(error, this.entityManager, this.entityClass, references)) {
        throw error;
      }

      // The lookup fails when the application runs this service inside a transaction of its own, which the violation
      // aborted. The violation is then the error to report.
      const missing = await findMissingReferences(this.entityManager, this.entityClass, references).catch(() => []);

      if (missing.length === 0) {
        throw error;
      }

      throw buildMissingReferencesError(missing, { cause: error });
    }
  }

  /**
   * Answers `404` when one of the {@link uncheckedReferences} does not exist: the write would succeed without it, so it
   * cannot be left to the database as in {@link writeLinking}. Costs a query for each such relationship the document
   * names, and none for the rest.
   */
  private async ensureLinkableOrThrow(manager: EntityManager, references: readonly IRelatedReference[]): Promise<void> {
    const unchecked = uncheckedReferences(manager, this.entityClass, references);

    const missing = await findMissingReferences(manager, this.entityClass, unchecked);

    if (missing.length > 0) {
      // Again with every reference, so the answer names all the missing ones at once.
      throw buildMissingReferencesError(await findMissingReferences(manager, this.entityClass, references));
    }
  }

  /**
   * Writes the request's `relationships` onto a loaded entity and hands back the to-many ones for the caller to sync
   * after the save.
   *
   * Everything the body carries is applied: what an update may change is decided upstream, by the write document
   * (`getJsonApiUpdateDto`) — a member missing from it is stripped by validation and never gets here. So this loop has
   * no business second-guessing the request; a relationship that arrives is one the resource accepts.
   */
  private applyRelationships(
    entity: TEntity,
    relationships: Record<string, unknown>,
    manager: EntityManager
  ): IToManyRelationshipWrite[] {
    const ormMetadata = manager.connection.getMetadata(this.entityClass);

    const toManyWrites: IToManyRelationshipWrite[] = [];

    for (const relation of ormMetadata.relations) {
      const linkage = relationships[relation.propertyName];

      if (!isRelationshipLinkage(linkage)) {
        continue;
      }

      const value = linkage.data;

      // A linkage of the wrong arity for the relation (an array on a to-one, or
      // the reverse) is the write document's to reject; there is nothing to apply.
      if (relation.isOneToMany || relation.isManyToMany) {
        if (Array.isArray(value)) {
          toManyWrites.push({
            relationshipName: relation.propertyName,
            ids: this.ensureRelationshipIdentifiers(value),
          });
        }

        continue;
      }

      if (!Array.isArray(value)) {
        this.assignToOneRelationship(
          entity,
          relation,
          value === null ? null : this.ensureRelationshipId(relation.propertyName, value)
        );
      }
    }

    return toManyWrites;
  }

  /**
   * Points a to-one relationship at `relatedId` (or unlinks it with `null`), writing **both** the relation property and
   * its join column(s).
   *
   * Both, because TypeORM reads a join column through the relation only while that property holds an object
   * (`ColumnMetadata.getEntityValue`): a bare `null` falls back to the `@RelationId` mirror — which still carries the
   * previous id — so no change is detected and the unlink never reaches SQL.
   */
  private assignToOneRelationship(entity: TEntity, relation: RelationMetadata, relatedId: string | null): void {
    if (relatedId === null && !relation.isNullable) {
      throw new JsonApiHttpException(
        {
          status: String(HttpStatus.UNPROCESSABLE_ENTITY),
          code: JSON_API_ERROR_CODES.REQUIRED_RELATIONSHIP,
          detail: `Relationship "${relation.propertyName}" is required and cannot be unlinked.`,
          source: { pointer: `/data/relationships/${relation.propertyName}/data` },
        },
        HttpStatus.UNPROCESSABLE_ENTITY
      );
    }

    assignRelation(entity, relation.propertyName, relatedId === null ? null : { id: relatedId });

    for (const joinColumn of relation.joinColumns) {
      assignRelation(entity, joinColumn.propertyName, relatedId);
    }
  }

  /**
   * The ids currently linked through a to-many relationship.
   */
  private async readToManyRelationshipIds(
    manager: EntityManager,
    id: string | number,
    relationshipName: string
  ): Promise<string[]> {
    const { relationTargetMetadata } = this.getToManyRelationshipMetadataOrThrow(relationshipName);

    const related = await manager
      .createQueryBuilder()
      .relation(this.entityClass, relationshipName)
      .of(id)
      .loadMany<ObjectLiteral>();

    return this.buildRelationshipIdentifiers(related, relationTargetMetadata).map((item) => item.id);
  }

  /**
   * Replaces a to-many relationship with `ids`, adding and removing only what differs.
   */
  private async syncToManyRelationship(
    manager: EntityManager,
    id: string | number,
    relationshipName: string,
    ids: string[]
  ): Promise<void> {
    const { relation } = this.getToManyRelationshipMetadataOrThrow(relationshipName);

    const existingIds = new Set(await this.readToManyRelationshipIds(manager, id, relationshipName));

    const requestedIds = new Set(ids);

    const toAdd = [...requestedIds].filter((value) => !existingIds.has(value));

    const toRemove = [...existingIds].filter((value) => !requestedIds.has(value));

    // Removed first: a uuid sent in upper case is in both lists, as the member to add and as the one to remove.
    await manager.createQueryBuilder().relation(this.entityClass, relationshipName).of(id).remove(toRemove);

    await linkToManyMembers(manager, relation, id, toAdd);
  }

  private async maybeReload(entity: TEntity, options: IServiceOperationOptions): Promise<TEntity> {
    if (!options.queryParams) {
      return entity;
    }

    const idValue = entity[this.primaryKeyFieldName];

    if (typeof idValue !== 'string' && typeof idValue !== 'number') {
      return entity;
    }

    return this.findOne(idValue, options);
  }

  private collectAssociations(
    relationships: Record<string, unknown> | undefined
  ): Record<string, { id: string }[] | { id: string } | null> {
    const associations: Record<string, { id: string }[] | { id: string } | null> = {};

    if (!relationships) {
      return associations;
    }

    for (const [key, value] of Object.entries(relationships)) {
      if (!isRelationshipLinkage(value)) {
        continue;
      }

      const linkage = value.data;

      if (linkage === null) {
        associations[key] = null;

        continue;
      }

      if (Array.isArray(linkage)) {
        const identifiers = linkage
          .map((item) => (typeof item.id === 'string' && item.id.length > 0 ? { id: item.id } : null))
          .filter((item): item is { id: string } => item !== null);

        if (identifiers.length !== linkage.length) {
          throw new BadRequestException(`Relationship "${key}" must include valid resource identifiers.`);
        }

        associations[key] = identifiers;

        continue;
      }

      if (typeof linkage.id !== 'string' || linkage.id.length === 0) {
        throw new BadRequestException(`Relationship "${key}" requires an id.`);
      }

      associations[key] = { id: linkage.id };
    }

    return associations;
  }

  /**
   * The caller's `scope` as this entity's `where`. A scope is a plain record built from a rule's dotted paths, so it is
   * typed over `ObjectLiteral`; it narrows to this entity's shape here, once, where every operation reads it.
   */
  private callerScope(options: IServiceOperationOptions): RowScope<TEntity> | undefined {
    return options.scope;
  }

  /**
   * `{ id }` AND the caller's scope: the row has to exist AND be within reach, or it reads as absent. Every
   * id-addressed operation resolves through this, so none can answer for a row the collection would not list.
   */
  private scopedWhere(
    id: string | number,
    options: IServiceOperationOptions
  ): FindOptionsWhere<TEntity> | FindOptionsWhere<TEntity>[] {
    const where = { [this.primaryKeyFieldName]: id } as FindOptionsWhere<TEntity>;

    const scope = this.callerScope(options);

    return scope === undefined ? where : scopeWhere(where, scope);
  }

  /**
   * A malformed id is `404`, never a `500` — see {@link assertResolvableId}, which is exported so a service can apply
   * the same rule to a **parent** entity whose id arrives from the path (this one only ever guards the resource's
   * own).
   */
  private ensureResolvableIdOrThrow(id: string | number): void {
    assertResolvableId(this.entityClass, id, this.entityManager);
  }

  /**
   * A body that names the id of the resource it creates is refused with `403`, before anything is written: the server
   * assigns ids, and JSON:API asks a server that does not accept client-generated ones to answer so. The create
   * document already refuses it; this covers a body that reaches the service some other way.
   */
  private ensureNoClientIdOrThrow(body: IServiceOperationBody<unknown>): void {
    if (typeof body.data.id !== 'string') {
      return;
    }

    throw new JsonApiHttpException({
      status: String(HttpStatus.FORBIDDEN),
      code: JSON_API_ERROR_CODES.CLIENT_GENERATED_ID,
      detail: 'Ids are assigned by the server: leave id out of a document that creates a resource.',
      source: { pointer: '/data/id' },
    });
  }

  /**
   * A document that names another resource than the one being updated is a conflict, answered `409` before anything is
   * read. `id` is what the route resolved, so a route without one in its path, such as `/me`, is checked against the
   * resource it stands for. A body without `data.id` is not checked: the update document requires it, so only a body
   * built in code lacks it.
   */
  private ensureSameResourceOrThrow(id: string | number, body: IServiceOperationBody<unknown>): void {
    const documentId = body.data.id;

    if (documentId === undefined || documentId === String(id)) {
      return;
    }

    throw new JsonApiHttpException({
      status: String(HttpStatus.CONFLICT),
      code: JSON_API_ERROR_CODES.RESOURCE_ID_MISMATCH,
      detail: `Id must be '${String(id)}', the id of the resource being updated.`,
      source: { pointer: '/data/id' },
    });
  }

  private async ensureEntityExistsOrThrow(id: string | number): Promise<void> {
    const where = { [this.primaryKeyFieldName]: id } as FindOptionsWhere<TEntity>;

    await this.entityManager.findOneByOrFail(this.entityClass, where);
  }

  private getToManyRelationshipMetadataOrThrow(relationshipName: string): {
    relation: RelationMetadata;
    relationTarget: ResourceClass;
    relationTargetMetadata: JsonApiResourceMetadata;
  } {
    const metadata = this.entityManager.connection.getMetadata(this.entityClass);

    const relation = metadata.relations.find((item) => item.propertyName === relationshipName);

    if (!relation) {
      throw new BadRequestException(`Relationship "${relationshipName}" is not defined on ${metadata.name}.`);
    }

    if (!relation.isManyToMany && !relation.isOneToMany) {
      throw new BadRequestException(`Relationship "${relationshipName}" is not a to-many relationship.`);
    }

    const target = relation.inverseEntityMetadata.target;

    if (typeof target !== 'function') {
      throw new BadRequestException(`Relationship "${relationshipName}" target cannot be resolved.`);
    }

    const targetMetadata = reflector.get(JsonApiResource, target as ResourceClass);

    if (!targetMetadata) {
      throw new BadRequestException(`Relationship "${relationshipName}" target is missing @JsonApiResource metadata.`);
    }

    return { relation, relationTarget: target as ResourceClass, relationTargetMetadata: targetMetadata };
  }

  private ensureRelationshipIdentifiers(identifiers: { id?: string }[]): string[] {
    const ids = identifiers
      .map((item) => item.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);

    if (ids.length !== identifiers.length) {
      throw new BadRequestException('Relationship data must include valid resource identifiers.');
    }

    return [...new Set(ids)];
  }

  /**
   * The id of a to-one linkage — same requirement `create` puts on it, so a `PATCH` cannot slip an empty one through.
   */
  private ensureRelationshipId(relationshipName: string, linkage: { id?: string }): string {
    if (typeof linkage.id !== 'string' || linkage.id.length === 0) {
      throw new BadRequestException(`Relationship "${relationshipName}" requires an id.`);
    }

    return linkage.id;
  }

  private buildRelationshipIdentifiers(
    entities: ObjectLiteral[],
    relationTargetMetadata: JsonApiResourceMetadata
  ): IJsonApiResourceRelationshipData[] {
    const idPropertyName = relationTargetMetadata.idPropertyName;

    return entities.map((entity) => ({
      type: relationTargetMetadata.resourceType,
      id: String(entity[idPropertyName]),
    }));
  }
}
