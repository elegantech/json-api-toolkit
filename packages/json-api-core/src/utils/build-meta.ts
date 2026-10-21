import type { ICrudMetadata, IOpenEndedPageMetadata } from '../types/json-api.types.js';

export const buildMeta = (
  totalItems: number,
  itemCount: number,
  itemsPerPage: number,
  currentPage: number
): ICrudMetadata => ({
  totalItems,
  itemCount,
  itemsPerPage,
  totalPages: itemsPerPage > 0 ? Math.ceil(totalItems / itemsPerPage) : 0,
  currentPage,
});

/**
 * Meta of a page whose collection size is unknown: see {@link IOpenEndedPageMetadata}.
 */
export const buildOpenEndedPageMeta = (
  itemCount: number,
  itemsPerPage: number,
  currentPage: number,
  hasNextPage: boolean
): IOpenEndedPageMetadata => ({
  itemCount,
  itemsPerPage,
  currentPage,
  hasNextPage,
});
