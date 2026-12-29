# Core overview

`@elegantech/json-api-core` holds the [JSON:API](https://jsonapi.org) building blocks the rest of the toolkit stands on: TypeScript types for documents, resources and errors, the constants and utilities around them, and [the filter dialect](/core/filter-dialect).

- **Framework-agnostic.** Nothing here knows about NestJS, TypeORM or any HTTP library.
- **One filter dialect.** The grammar of `filter[...]`, the same in a URL and in code, with a parser between the two.

## Install

::: code-group

```sh [nub]
nub add @elegantech/json-api-core
```

```sh [pnpm]
pnpm add @elegantech/json-api-core
```

```sh [npm]
npm add @elegantech/json-api-core
```

```sh [yarn]
yarn add @elegantech/json-api-core
```

```sh [bun]
bun add @elegantech/json-api-core
```

:::

Requires Node.js 24 or later.

## What's inside

Every entry point is also re-exported from the package root.

| Entry point | What you get |
| --- | --- |
| `@elegantech/json-api-core/types` | Document shapes (`IJsonApiSingleResponse`, `IJsonApiMultipleResponse`, `IJsonApiResourceData`, relationships, links) and the `ResourceClass` / `ClassType` constructor types. |
| `@elegantech/json-api-core/resource` | `JsonApiResourceMetadata`: the normalized configuration of a resource, which framework decorators attach. |
| `@elegantech/json-api-core/errors` | `IJsonApiError`, `IJsonApiErrorsResponse`, `IJsonApiErrorSource`. |
| `@elegantech/json-api-core/query` | The filter dialect: `FILTER_OPERATORS`, `FilterOp`, `parseFilterParameters`, `formatFilterParameter`, the grammar predicates (`isValidJsonApiFilter`, `isOperatorObject`, `isPlainObject`) and the types of the `filter` and `fields` parameters. |
| `@elegantech/json-api-core/utils` | `buildMeta` / `buildOpenEndedPageMeta` (pagination meta, with a known total or with `hasNextPage` alone), RFC 6901 JSON Pointer helpers, the media-type helpers (`includesJsonApiMediaType`, `parseMediaTypes`, and `findJsonApiContentTypeDefect` / `findJsonApiAcceptDefect` for the parameters a request may not send), the soft-delete filter splitter and `toOneRelationshipId` (the id a to-one linkage names). |

## Constants

| Constant                   | Value                                |
| -------------------------- | ------------------------------------ |
| `JSON_API_MEDIA_TYPE`      | `application/vnd.api+json`           |
| `DEFAULT_PAGE_SIZE`        | `25`                                 |
| `JSON_API_VERSION_DEFAULT` | `1.1`, of the type `JsonApiVersion`. |
| `JSON_API_VERSION_1_0`     | `1.0`                                |
| `JSON_API_VERSION_1_1`     | `1.1`                                |
