import { describe, expect, it } from 'vitest';

import { buildMeta, buildOpenEndedPageMeta } from './build-meta.js';

describe('buildMeta', () => {
  it('computes totalPages from total and page size', () => {
    expect(buildMeta(100, 25, 25, 1)).toEqual({
      totalItems: 100,
      itemCount: 25,
      itemsPerPage: 25,
      totalPages: 4,
      currentPage: 1,
    });
  });

  it('rounds totalPages up for partial pages', () => {
    expect(buildMeta(11, 1, 25, 1).totalPages).toBe(1);

    expect(buildMeta(26, 1, 25, 2).totalPages).toBe(2);
  });

  it('returns zero pages when total is zero', () => {
    expect(buildMeta(0, 0, 25, 1)).toEqual({
      totalItems: 0,
      itemCount: 0,
      itemsPerPage: 25,
      totalPages: 0,
      currentPage: 1,
    });
  });

  it('guards against a zero page size', () => {
    expect(buildMeta(5, 5, 0, 1).totalPages).toBe(0);
  });
});

describe('buildOpenEndedPageMeta', () => {
  // No total to derive pages from: whether a next page exists is all the upstream said.
  it('describes a page by whether a next one exists, with no totals', () => {
    expect(buildOpenEndedPageMeta(25, 25, 2, true)).toEqual({
      itemCount: 25,
      itemsPerPage: 25,
      currentPage: 2,
      hasNextPage: true,
    });

    expect(buildOpenEndedPageMeta(3, 25, 3, false)).not.toHaveProperty('totalPages');
  });
});
