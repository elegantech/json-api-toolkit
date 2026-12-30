import type { EntityManager, EntityMetadata } from 'typeorm';
import type { RelationMetadata } from 'typeorm/metadata/RelationMetadata.js';

import type { ClassType, IJsonApiResourceRelationshipData } from '@elegantech/json-api-core';

import { findIdDefect } from '#/utils/find-id-defect.js';

type RelationshipLinkage = IJsonApiResourceRelationshipData | IJsonApiResourceRelationshipData[] | null;

/**
 * A resource the request document links to.
 *
 * @internal
 */
export interface IRelatedReference {
  relationshipName: string;
  id: string;

  /**
   * Where the document names it.
   */
  pointer: string;
}

/**
 * SQLSTATE of a foreign key violation in PostgreSQL.
 */
const FOREIGN_KEY_VIOLATION = '23503';

/**
 * @internal
 */
export const isRelationshipLinkage = (value: unknown): value is { data: RelationshipLinkage } =>
  value !== null && typeof value === 'object' && 'data' in value;

/**
 * The resources one linkage names. `pointer` is where the linkage is in the document. An identifier without an id is
 * left out: refusing it is up to whoever applies the linkage.
 *
 * @internal
 */
export const linkageReferences = (
  relationshipName: string,
  linkage: { id?: string } | { id?: string }[] | null,
  pointer: string
): IRelatedReference[] => {
  if (Array.isArray(linkage)) {
    return linkage.flatMap((item, index) => linkageReferences(relationshipName, item, `${pointer}/${String(index)}`));
  }

  return typeof linkage?.id === 'string' ? [{ relationshipName, id: linkage.id, pointer: `${pointer}/id` }] : [];
};

/**
 * The resources the `relationships` of a resource object name.
 *
 * @internal
 */
export const relationshipsReferences = (relationships: Record<string, unknown> | undefined): IRelatedReference[] =>
  Object.entries(relationships ?? {}).flatMap(([name, value]) =>
    isRelationshipLinkage(value) ? linkageReferences(name, value.data, `/data/relationships/${name}/data`) : []
  );

/**
 * Recognized by its shape and not with `instanceof`, for the reason `isEntityNotFoundError` gives: two copies of
 * `typeorm` may be installed.
 */
const isFailedQuery = (error: unknown): error is Error & { driverError: unknown } =>
  error instanceof Error && error.name === 'QueryFailedError' && 'driverError' in error;

/**
 * @internal
 */
export const isForeignKeyViolation = (error: unknown): boolean => {
  if (!isFailedQuery(error)) {
    return false;
  }

  const { driverError } = error;

  return (
    typeof driverError === 'object' &&
    driverError !== null &&
    'code' in driverError &&
    driverError.code === FOREIGN_KEY_VIOLATION
  );
};

const findRelation = (
  manager: EntityManager,
  entityClass: ClassType<object>,
  relationshipName: string
): RelationMetadata | undefined =>
  manager.connection.getMetadata(entityClass).relations.find((relation) => relation.propertyName === relationshipName);

/**
 * The ones of `references` that the database would not refuse if they did not exist:
 *
 * - Those whose own row holds the foreign key: the members of a one-to-many, and a one-to-one seen from the side that
 *   does not own it. Linking them updates that row, and an update that matches none is not an error.
 * - Those of a relation that cascades inserts, where TypeORM creates the missing resource when it saves a new entity.
 *
 * @internal
 */
export const uncheckedReferences = (
  manager: EntityManager,
  entityClass: ClassType<object>,
  references: readonly IRelatedReference[]
): IRelatedReference[] =>
  references.filter(({ relationshipName }) => {
    const relation = findRelation(manager, entityClass, relationshipName);

    return relation !== undefined && (relation.isOneToMany || relation.isOneToOneNotOwner || relation.isCascadeInsert);
  });

/**
 * Whether the key of `related` could hold `id`. The database refuses a query with one it could not, instead of finding
 * nothing.
 */
const canHoldId = (manager: EntityManager, related: EntityMetadata | undefined, id: string): boolean =>
  typeof related?.target !== 'function' || findIdDefect(related.target as ClassType<object>, id, manager) === undefined;

/**
 * Whether a write failed for something a missing resource explains: a foreign key, or an id among `references` that the
 * key of its resource could not hold. The ids decide the second, because an attribute out of range fails with the same
 * SQLSTATE.
 *
 * @internal
 */
export const isRefusedLink = (
  error: unknown,
  manager: EntityManager,
  entityClass: ClassType<object>,
  references: readonly IRelatedReference[]
): boolean =>
  isForeignKeyViolation(error) ||
  (isFailedQuery(error) &&
    references.some(
      ({ relationshipName, id }) =>
        !canHoldId(manager, findRelation(manager, entityClass, relationshipName)?.inverseEntityMetadata, id)
    ));

/**
 * Which of `references` name a resource that does not exist. A soft-deleted one does: its row satisfies the foreign
 * key.
 *
 * @internal
 */
export const findMissingReferences = async (
  manager: EntityManager,
  entityClass: ClassType<object>,
  references: readonly IRelatedReference[]
): Promise<IRelatedReference[]> => {
  const missing: IRelatedReference[] = [];

  for (const [relationshipName, named] of Map.groupBy(references, (reference) => reference.relationshipName)) {
    const target = findRelation(manager, entityClass, relationshipName)?.inverseEntityMetadata;

    const key = target?.primaryColumns[0]?.propertyName;

    if (target === undefined || key === undefined) {
      continue;
    }

    const ids = named.map(({ id }) => id).filter((id) => canHoldId(manager, target, id));

    const rows =
      ids.length === 0
        ? []
        : await manager
            .createQueryBuilder(target.target, 'related')
            .select(`related.${key}`, 'id')
            .where(`related.${key} IN (:...ids)`, { ids })
            .withDeleted()
            .getRawMany<{ id: unknown }>();

    // The database matches a uuid whatever its case, and always answers it in lower case.
    const existing = new Set(rows.map(({ id }) => String(id).toLowerCase()));

    missing.push(...named.filter(({ id }) => !existing.has(id.toLowerCase())));
  }

  return missing;
};
