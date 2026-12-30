import type { EntityManager, ObjectLiteral } from 'typeorm';
import type { RelationMetadata } from 'typeorm/metadata/RelationMetadata.js';

/**
 * Links the resource `id` to `memberIds` through a to-many relation. The ones that are already linked stay as they are.
 *
 * `RelationQueryBuilder.add` does so for a one-to-many, where it writes the foreign key of each member. For a
 * many-to-many it inserts into the junction table and fails on a link that exists, with no option to skip it: hence the
 * insert below.
 *
 * @internal
 */
export const linkToManyMembers = async (
  manager: EntityManager,
  relation: RelationMetadata,
  id: string | number,
  memberIds: string[]
): Promise<void> => {
  if (memberIds.length === 0) {
    return;
  }

  const junction = relation.junctionEntityMetadata;

  if (junction === undefined) {
    await manager
      .createQueryBuilder()
      .relation(relation.entityMetadata.target, relation.propertyPath)
      .of(id)
      .add(memberIds);

    return;
  }

  const [ownColumns, memberColumns] = relation.isManyToManyOwner
    ? [junction.ownerColumns, junction.inverseColumns]
    : [junction.inverseColumns, junction.ownerColumns];

  const links = memberIds.map((memberId): ObjectLiteral =>
    Object.fromEntries([
      ...ownColumns.map(({ propertyName }) => [propertyName, id]),
      ...memberColumns.map(({ propertyName }) => [propertyName, memberId]),
    ])
  );

  await manager
    .createQueryBuilder()
    .insert()
    .into(junction.tablePath)
    .values(links)
    .orIgnore()
    .updateEntity(false)
    .execute();
};
