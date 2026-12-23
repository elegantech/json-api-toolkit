# @elegantech/json-api-testing

Testing utilities for [JSON:API](https://jsonapi.org) services: validators that check a value against the specification, throwing assertions that narrow its type and `expect` matchers — plus, for services that speak the Elegant toolkit dialect, a typed query-string builder and a supertest agent.

The spec helpers work against any JSON:API server. What belongs to the toolkit — the filter dialect and the pagination meta — sits behind its own entry points.

Built on [`@elegantech/json-api-core`](../json-api-core) (framework-agnostic types + the filter dialect).

## Install

```sh
pnpm add -D @elegantech/json-api-testing
```

Optional peer dependencies, each needed only by the entry point that uses it: `vitest` ^5 and `supertest` ^7. Requires Node.js >= 24.

## Entry points

- `@elegantech/json-api-testing` — validators, assertions, the spec matchers (`jsonApiMatchers`) and their types. Needs no peer dependency.
- `@elegantech/json-api-testing/vitest` — registers every matcher in Vitest and types them.
- `@elegantech/json-api-testing/toolkit` — `jsonApiQuery` and the toolkit-convention matchers (`toolkitMatchers`).
- `@elegantech/json-api-testing/supertest` — `jsonApiAgent`. Kept out of `/toolkit` so that the other entries work without supertest installed.

## Matchers

Import the Vitest entry from a setup file (`test.setupFiles` in `vitest.config.ts`). It calls `expect.extend` and augments Vitest's `Matchers` interface:

```ts
// vitest.setup.ts
import '@elegantech/json-api-testing/vitest';
```

```ts
// `agent` is the supertest agent described below.
const response = await agent.get('/articles', { query: { page: { number: 2, size: 10 } } });

expect(response).toHaveJsonApiContentType();
expect(response.body).toBeJsonApiDocument();
expect(response.body).toHavePaginationLinks({ prev: true, next: null });
expect(response.body).toHaveJsonApiPaginationMeta({ currentPage: 2, itemsPerPage: 10 });
```

- `toBeJsonApiDocument()`, `toBeJsonApiResourceObject()`, `toBeJsonApiResourceIdentifier()` — the received value is valid under the specification.
- `toHaveJsonApiErrors(expected?)` — the received value is an error document with at least one valid error object. Each partial in `expected` must match one of the errors: `expect(body).toHaveJsonApiErrors([{ status: '422', source: { pointer: '/data/attributes/title' } }])`.
- `toHaveJsonApiContentType()` — a header string, or anything with a `headers` record such as a supertest response, carries the JSON:API media type.
- `toHavePaginationLinks(expected?)` — the document has top-level pagination links. Per link (`first`, `last`, `prev`, `next`), `true` requires it present and non-null, `null` requires it explicitly null, and a string requires that exact URL. Without `expected`, one valid pagination link is enough.
- `toHaveJsonApiPaginationMeta(expected?)` — the document's `meta`, or a meta object, carries `totalItems`, `itemsPerPage`, `totalPages` and `currentPage` as numbers, with `totalPages` coherent with the other two totals; every member given in `expected` must match exactly. This meta is the toolkit convention produced by `buildMeta` in `@elegantech/json-api-core`, not part of the specification.

Every matcher lists all the issues it found in its failure message and supports `.not`.

**Jest and other runners.** The matchers are plain `expect.extend`-compatible functions: `expect.extend({ ...jsonApiMatchers, ...toolkitMatchers })`. The typings ship for Vitest only.

## Validators and assertions

A validator returns the specification violations it found, and an empty array means the value is valid. The matchers and the assertions are built on them:

```ts
import { validateJsonApiDocument } from '@elegantech/json-api-testing';

validateJsonApiDocument({ data: [{ id: '1' }] });
// [{ path: '$.data[0].type', message: 'must be a non-empty string', spec: 'document-resource-object-identification' }]
```

An assertion throws an `Error` that lists every issue, one per line, and narrows the type of the value it checked:

```ts
import { assertJsonApiDocument } from '@elegantech/json-api-testing';

assertJsonApiDocument(body); // `body` is a `JsonApiDocument` from here on
```

| Checks                     | Validator                           | Assertion                         |
| -------------------------- | ----------------------------------- | --------------------------------- |
| Top-level document         | `validateJsonApiDocument`           | `assertJsonApiDocument`           |
| Resource object            | `validateJsonApiResourceObject`     | `assertJsonApiResourceObject`     |
| Resource identifier object | `validateJsonApiResourceIdentifier` | `assertJsonApiResourceIdentifier` |
| Error object               | `validateJsonApiErrorObject`        | `assertJsonApiErrorObject`        |
| `Content-Type` header      | `validateJsonApiContentType`        | `assertJsonApiContentType`        |

**Specification version.** Validators, assertions and the matchers that take options accept `{ version: '1.0' }`; the default is `'1.1'`. The version decides, among other rules, whether `lid` identifies a resource and which media type parameters are allowed.

## Query strings

`jsonApiQuery` serializes a typed query into the bracket notation that Express' extended query parser reads. A filter is written as in code, with the `$` operators of `@elegantech/json-api-core` and nested relations, and comes out with the names a URL takes:

```ts
import { jsonApiQuery } from '@elegantech/json-api-testing/toolkit';

jsonApiQuery({
  filter: {
    status: 'published',
    views: { $gte: 100 },
    author: { name: { $ilike: 'jane' } },
    $or: [{ lang: 'en' }, { lang: 'es' }],
  },
  page: { number: 2, size: 10 },
  sort: ['-createdAt', 'title'],
  include: 'author',
  fields: { articles: ['title', 'body'] },
});
// ?filter[status]=published&filter[views][gte]=100&filter[author.name][ilike]=jane
//   &filter[or][0][lang]=en&filter[or][1][lang]=es&page[number]=2&page[size]=10
//   &sort=-createdAt,title&include=author&fields[articles]=title,body
```

It returns `''` for an empty query and a string starting with `?` otherwise. Keys and values are percent-encoded; the brackets and the commas that join list values stay literal.

## Supertest agent

`jsonApiAgent` wraps supertest and presets the content negotiation headers: `Accept` on every request, and `Content-Type` on the ones that send a document. Each method returns supertest's `Test`, so `.expect()` and the rest keep working:

```ts
import { jsonApiAgent } from '@elegantech/json-api-testing/supertest';

const agent = jsonApiAgent(app.getHttpServer(), { bearer: token });

await agent.get('/articles', { query: { filter: { status: 'published' } } }).expect(200);
await agent.post('/articles', { data: { type: 'articles', attributes: { title: 'Hello' } } }).expect(201);
await agent.patch('/articles/1', { data: { type: 'articles', id: '1', attributes: { title: 'Bye' } } });
await agent.delete('/articles/1').expect(204);

const admin = agent.with({ bearer: adminToken });
```

- The target is anything supertest accepts: an `http.Server`, a request listener or a URL.
- `get` takes a `query` in the shape `jsonApiQuery` serializes.
- `headers` in the defaults are applied after the presets, so they can override `Accept` and `Content-Type`. `bearer` sets `Authorization` last.
- `with()` derives an agent for the same target: it merges `headers` and replaces `bearer`.

## Related packages

- `@elegantech/json-api-core` — framework-agnostic types, constants and the filter dialect.
- `@elegantech/json-api-nestjs-typeorm` — the NestJS 11/12 + TypeORM server implementation.

## License

Licensed under the [MIT License](./LICENSE).
