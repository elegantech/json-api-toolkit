import type { JsonApiFilterDto } from '../query/query-param.types.js';

/**
 * Truthy forms accepted for the soft-delete switch (`true`, `'true'`, `'1'`, `1`).
 *
 * @since 0.1.0
 */
export const isWithDeletedValue = (value: unknown): boolean =>
  value === true || value === 'true' || value === '1' || value === 1;

/**
 * Splits the JSON:API soft-delete switch — `filter[withDeleted]=true` — from the column filters, so the remainder maps
 * to entity properties only. The same collection/member endpoints serve soft-deleted rows through this filter member;
 * there is no separate route. Server CRUD layers consume it to set the ORM's `withDeleted` find option; callers that
 * must authorize the switch (e.g. admin-only visibility) can inspect it with the same helper.
 *
 * @since 0.1.0
 */
export const extractWithDeletedFilter = (
  filter: JsonApiFilterDto | undefined
): { filter: JsonApiFilterDto | undefined; withDeleted: boolean } => {
  if (!filter || typeof filter !== 'object') {
    return { filter, withDeleted: false };
  }

  const { withDeleted: rawWithDeleted, ...rest } = filter;

  return {
    filter: Object.keys(rest).length > 0 ? rest : undefined,
    withDeleted: isWithDeletedValue(rawWithDeleted),
  };
};
