import type { EntityManager } from 'typeorm';

import type { ClassType, IJsonApiResourceRelationshipData } from '@elegantech/json-api-core';

type RelationshipLinkage = IJsonApiResourceRelationshipData | IJsonApiResourceRelationshipData[] | null;

/**
 * A resource the request document links to.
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

export const isRelationshipLinkage = (value: unknown): value is { data: RelationshipLinkage } =>
  value !== null && typeof value === 'object' && 'data' in value;

/**
 * The resources one linkage names. `pointer` is where the linkage is in the document. An identifier without an id is
 * left out: refusing it is up to whoever applies the linkage.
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
 */
export const relationshipsReferences = (relationships: Record<string, unknown> | undefined): IRelatedReference[] =>
  Object.entries(relationships ?? {}).flatMap(([name, value]) =>
    isRelationshipLinkage(value) ? linkageReferences(name, value.data, `/data/relationships/${name}/data`) : []
  );

/**
 * Recognized by its shape and not with `instanceof`, for the reason `isEntityNotFoundError` gives: two copies of
 * `typeorm` may be installed.
 */
export const isForeignKeyViolation = (error: unknown): boolean => {
  if (!(error instanceof Error) || error.name !== 'QueryFailedError' || !('driverError' in error)) {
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

/**
 * Which of `references` name a resource that does not exist. A soft-deleted one does: its row satisfies the foreign
 * key.
 */
export const findMissingReferences = async (
  manager: EntityManager,
  entityClass: ClassType<object>,
  references: readonly IRelatedReference[]
): Promise<IRelatedReference[]> => {
  const { relations } = manager.connection.getMetadata(entityClass);

  const missing: IRelatedReference[] = [];

  for (const [relationshipName, named] of Map.groupBy(references, (reference) => reference.relationshipName)) {
    const target = relations.find((relation) => relation.propertyName === relationshipName)?.inverseEntityMetadata;

    const key = target?.primaryColumns[0]?.propertyName;

    if (target === undefined || key === undefined) {
      continue;
    }

    const rows = await manager
      .createQueryBuilder(target.target, 'related')
      .select(`related.${key}`, 'id')
      .where(`related.${key} IN (:...ids)`, { ids: named.map(({ id }) => id) })
      .withDeleted()
      .getRawMany<{ id: unknown }>();

    // The database matches a uuid whatever its case, and always answers it in lower case.
    const existing = new Set(rows.map(({ id }) => String(id).toLowerCase()));

    missing.push(...named.filter(({ id }) => !existing.has(id.toLowerCase())));
  }

  return missing;
};
