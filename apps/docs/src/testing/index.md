# Testing overview

`@elegantech/json-api-testing` tests any [JSON:API](https://jsonapi.org) service against the specification: validators, assertions that narrow types and `expect` matchers, plus a typed query builder and a supertest agent for services that speak the toolkit's dialect.

```ts
const response = await agent.get('/articles', {
  query: { page: { number: 2, size: 10 } },
});

expect(response).toHaveJsonApiContentType();
expect(response.body).toBeJsonApiDocument();
expect(response.body).toHavePaginationLinks({ prev: true, next: null });
```

- **Works against any JSON:API service.** The spec helpers assume nothing about the toolkit. What belongs to it, the filter dialect and the pagination meta, sits behind its own entry points.
- **Every issue at once.** A failure lists each violation with the path of the member at fault, and a validator also names the rule of the specification it breaks.
- **JSON:API 1.1 and 1.0.** One option switches the rules that differ.
- **Nothing to install that you do not use.** `vitest` and `supertest` are optional peers, each needed by one entry point.

## Install

::: code-group

```sh [nub]
nub add -D @elegantech/json-api-testing
```

```sh [pnpm]
pnpm add -D @elegantech/json-api-testing
```

```sh [npm]
npm add -D @elegantech/json-api-testing
```

```sh [yarn]
yarn add -D @elegantech/json-api-testing
```

```sh [bun]
bun add -d @elegantech/json-api-testing
```

:::

Requires Node.js 24 or later. It is built on [`@elegantech/json-api-core`](/core/), which comes with it.

## Entry points

| Entry point | What you get | Peer needed |
| --- | --- | --- |
| `@elegantech/json-api-testing` | [Validators and assertions](/testing/validators), the spec matchers (`jsonApiMatchers`) and their types. | None |
| `@elegantech/json-api-testing/vitest` | Registers every [matcher](/testing/matchers) in Vitest and types them. | `vitest` ^5 |
| `@elegantech/json-api-testing/toolkit` | [`jsonApiQuery`](/testing/query-strings) and the matchers of the toolkit's conventions (`toolkitMatchers`). | None |
| `@elegantech/json-api-testing/supertest` | [`jsonApiAgent`](/testing/supertest-agent). Kept apart from the `toolkit` entry, so the others work without supertest. | `supertest` ^7 |

## Specification version

Validators, assertions and the matchers that take options accept `{ version: '1.0' }`, and the default is `'1.1'`. The version decides, among other rules, whether `lid` identifies a resource and which media type parameters are allowed.
