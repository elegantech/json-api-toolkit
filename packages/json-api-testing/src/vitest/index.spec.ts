import { describe, expect, it } from 'vitest';

// Importing the entry registers every matcher via `expect.extend` and applies the typed `Matchers` augmentation this
// very file compiles against.
import './index.js';

describe('vitest entry', () => {
  it('registers the spec matchers with typings', () => {
    expect({ data: { type: 'articles', id: '1' } }).toBeJsonApiDocument();

    expect({ data: { type: 'articles', lid: 'local-1' } }).toBeJsonApiDocument({ version: '1.1' });

    expect({}).not.toBeJsonApiDocument();

    expect({ type: 'people', id: '9' }).toBeJsonApiResourceIdentifier();

    expect({ errors: [{ status: '404' }] }).toHaveJsonApiErrors([{ status: '404' }]);

    expect('application/vnd.api+json').toHaveJsonApiContentType();

    expect({ data: [], links: { next: null } }).toHavePaginationLinks({ next: null });
  });

  it('registers the toolkit matchers', () => {
    expect({
      totalItems: 30,
      itemCount: 10,
      itemsPerPage: 10,
      totalPages: 3,
      currentPage: 1,
    }).toHaveJsonApiPaginationMeta({
      totalPages: 3,
    });

    expect({ data: [] }).not.toHaveJsonApiPaginationMeta();
  });
});
