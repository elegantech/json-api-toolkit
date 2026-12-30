import type { IJsonApiRelationship } from '../types/json-api.types.js';

/**
 * The id a to-one relationship's linkage names (`{ data: { type, id } }`).
 *
 * Returns `undefined` for the three shapes that name no single id: an absent relationship, an explicit `null` linkage
 * (which means "unset", not "this id") and a to-many array. It answers only "which id was named", which is what a write
 * path needs to resolve a foreign key; a caller that must tell "unset" from "absent" reads `relationship.data` itself.
 *
 * @since 0.1.0
 */
export const toOneRelationshipId = (relationship?: IJsonApiRelationship): string | undefined => {
  const linkage = relationship?.data;

  if (linkage === null || linkage === undefined || Array.isArray(linkage)) {
    return undefined;
  }

  return linkage.id;
};
