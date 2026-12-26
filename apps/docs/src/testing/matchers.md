# Matchers

Import the Vitest entry from a setup file (`test.setupFiles` in `vitest.config.ts`). It calls `expect.extend` and augments Vitest's `Matchers` interface:

```ts [vitest.setup.ts]
import '@elegantech/json-api-testing/vitest';
```

```ts
// `agent` is the supertest agent of this package.
const response = await agent.get('/articles', {
  query: { page: { number: 2, size: 10 } },
});

expect(response).toHaveJsonApiContentType();
expect(response.body).toBeJsonApiDocument();
expect(response.body).toHavePaginationLinks({ prev: true, next: null });
expect(response.body).toHaveJsonApiPaginationMeta({
  currentPage: 2,
  itemsPerPage: 10,
});
```

| Matcher | Passes when the received value… |
| --- | --- |
| `toBeJsonApiDocument()` | is a valid top-level document. |
| `toBeJsonApiResourceObject()` | is a valid resource object. |
| `toBeJsonApiResourceIdentifier()` | is a valid resource identifier object. |
| `toHaveJsonApiErrors(expected?)` | is an error document with at least one valid error object. |
| `toHaveJsonApiContentType()` | carries the JSON:API media type: a header string, or anything with a `headers` record such as a response. |
| `toHavePaginationLinks(expected?)` | has top-level pagination links. |
| `toHaveJsonApiPaginationMeta(expected?)` | has the pagination meta of the toolkit, in its `meta` or as the value itself. |

Every matcher lists all the issues it found in its failure message, and supports `.not`.

## `toHaveJsonApiErrors`

`expected` takes partial error objects, and each one must match one of the errors:

```ts
expect(body).toHaveJsonApiErrors([
  { status: '422', source: { pointer: '/data/attributes/title' } },
]);
```

## `toHavePaginationLinks`

`expected` takes one value for each link (`first`, `last`, `prev`, `next`):

| Value    | Requires the link to be… |
| -------- | ------------------------ |
| `true`   | present and not null.    |
| `null`   | explicitly null.         |
| A string | that exact URL.          |

Without `expected`, one valid pagination link is enough.

## `toHaveJsonApiPaginationMeta`

It always requires `totalItems`, `itemsPerPage`, `totalPages` and `currentPage` as numbers, with `totalPages` coherent with the other two totals. Every member given in `expected` must match exactly:

```ts
expect(response.body).toHaveJsonApiPaginationMeta({
  currentPage: 2,
  itemsPerPage: 10,
});
```

::: info

This meta is the toolkit's convention, built by `buildMeta` in `@elegantech/json-api-core`. It is not part of the specification, which is why the matcher lives in `toolkitMatchers`.

:::

## Jest and other runners

The matchers are plain functions that `expect.extend` takes. The typings ship for Vitest only.

```ts
import { jsonApiMatchers } from '@elegantech/json-api-testing';
import { toolkitMatchers } from '@elegantech/json-api-testing/toolkit';

expect.extend({ ...jsonApiMatchers, ...toolkitMatchers });
```
