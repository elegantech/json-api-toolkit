import { describe, expect, it } from 'vitest';

import { buildMeta } from '@elegantech/json-api-core';

import { toolkitMatchers } from './matchers.js';

describe('toHaveJsonApiPaginationMeta', () => {
  it('accepts a meta object directly, including the buildMeta output', () => {
    const result = toolkitMatchers.toHaveJsonApiPaginationMeta(buildMeta(30, 10, 10, 1));

    expect(result.pass).toBe(true);

    expect(result.message()).toBe('expected value not to have the toolkit JSON:API pagination meta');
  });

  it('accepts a document and reads its top-level meta', () => {
    const document = { data: [], meta: buildMeta(30, 10, 10, 1) };

    expect(toolkitMatchers.toHaveJsonApiPaginationMeta(document).pass).toBe(true);

    expect(toolkitMatchers.toHaveJsonApiPaginationMeta(document, { totalItems: 30, totalPages: 3 }).pass).toBe(true);
  });

  it('requires the four members to be numbers', () => {
    const result = toolkitMatchers.toHaveJsonApiPaginationMeta({ totalItems: '30' });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.totalItems: must be a number');

    expect(result.message()).toContain('$.itemsPerPage: must be a number');

    expect(result.message()).toContain('$.totalPages: must be a number');

    expect(result.message()).toContain('$.currentPage: must be a number');
  });

  it('fails when totalPages is not coherent with totalItems and itemsPerPage', () => {
    const result = toolkitMatchers.toHaveJsonApiPaginationMeta({
      totalItems: 30,
      itemsPerPage: 10,
      totalPages: 5,
      currentPage: 1,
    });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain(
      '$.totalPages: must be coherent with `totalItems` and `itemsPerPage` (expected 3, received 5)'
    );
  });

  it('expects totalPages to be 0 when itemsPerPage is 0', () => {
    expect(
      toolkitMatchers.toHaveJsonApiPaginationMeta({ totalItems: 30, itemsPerPage: 0, totalPages: 0, currentPage: 1 })
        .pass
    ).toBe(true);

    expect(
      toolkitMatchers.toHaveJsonApiPaginationMeta({ totalItems: 30, itemsPerPage: 0, totalPages: 3, currentPage: 1 })
        .pass
    ).toBe(false);
  });

  it('checks itemCount only when expected', () => {
    const withoutItemCount = { totalItems: 30, itemsPerPage: 10, totalPages: 3, currentPage: 1 };

    expect(toolkitMatchers.toHaveJsonApiPaginationMeta(withoutItemCount).pass).toBe(true);

    const result = toolkitMatchers.toHaveJsonApiPaginationMeta(withoutItemCount, { itemCount: 10 });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.itemCount: must equal 10 (received undefined)');
  });

  it('subset-matches the expected members', () => {
    const result = toolkitMatchers.toHaveJsonApiPaginationMeta(buildMeta(30, 10, 10, 1), { currentPage: 2 });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.currentPage: must equal 2 (received 1)');
  });

  it('fails on values that carry no meta object', () => {
    expect(toolkitMatchers.toHaveJsonApiPaginationMeta(null).pass).toBe(false);

    const result = toolkitMatchers.toHaveJsonApiPaginationMeta({ data: [] });

    expect(result.pass).toBe(false);

    expect(result.message()).toContain('$.meta: must be an object carrying the toolkit pagination meta');
  });
});
