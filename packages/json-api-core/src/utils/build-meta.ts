import type { ICrudMetadata } from '../types/json-api.types.js';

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
