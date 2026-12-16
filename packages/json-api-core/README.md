# @elegantech/json-api-core

Framework-agnostic [JSON:API](https://jsonapi.org) building blocks: TypeScript types for documents, resources and errors, spec constants, JSON Pointer utilities — plus the Elegant toolkit **filter dialect** (the `$`-prefixed operators used by the server and client packages).

**Zero runtime dependencies.** This package is pure TypeScript; server implementations, test helpers and clients all build on it.

## Install

```sh
pnpm add @elegantech/json-api-core
```

Requires Node.js >= 24.

## What's inside

Every sub-path is also re-exported from the package root.

- `@elegantech/json-api-core/types` — document shapes (`IJsonApiSingleResponse`, `IJsonApiMultipleResponse`, `IJsonApiResourceData`, relationships, links), `ResourceClass` / `ClassType` constructor types, legacy body types.
- `@elegantech/json-api-core/resource` — `JsonApiResourceMetadata`, the normalized per-resource configuration model attached by framework decorators.
- `@elegantech/json-api-core/errors` — `IJsonApiError`, `IJsonApiErrorsResponse`, `IJsonApiErrorSource`.
- `@elegantech/json-api-core/query` — the filter dialect: `FILTER_OPERATORS`, `FilterOp`, grammar predicates (`isValidJsonApiFilter`, `isOperatorObject`, `isPlainObject`), sparse-fieldset / filter param types.
- `@elegantech/json-api-core/utils` — `buildMeta` / `buildOpenEndedPageMeta` (pagination meta, with a known total or with `hasNextPage` alone), RFC 6901 JSON Pointer helpers, media-type check, soft-delete filter splitter, `toOneRelationshipId` (the id a to-one linkage names).

Constants: `JSON_API_MEDIA_TYPE` (`application/vnd.api+json`), `DEFAULT_PAGE_SIZE`, and JSON:API version constants (`JsonApiVersion`, `JSON_API_VERSION_DEFAULT` = `1.1`).

## The filter dialect (not part of the JSON:API spec)

The JSON:API specification deliberately leaves filtering strategies to implementations. This toolkit standardizes a `$`-prefixed operator syntax in query strings:

```text
?filter[title][$ilike]=hello
?filter[age][$between]=18,65
?filter[author][name]=Jane            # nested relation filter
?filter[$or][0][status]=active&filter[$or][1][status]=pending
?filter[tags][$arrayContains]=a,b     # Postgres array columns
?filter[data][$valueInAnyKeyIlike]=x  # Postgres jsonb dictionaries
```

Every condition in a group must hold, including several on the same field: `?filter[age][$gte]=18&filter[age][$lte]=65` is a range, and a contradictory pair matches nothing. `$or` is the only way to make conditions alternatives.

Operators: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$like`, `$ilike`, `$in`, `$between`, `$isnull`, `$arrayContains`, `$arrayOverlap`, `$valueInAnyKeyEq`, `$valueInAnyKeyLike`, `$valueInAnyKeyIlike`.

## Related packages

- `@elegantech/json-api-nestjs-typeorm` — the NestJS 11/12 + TypeORM server implementation.
- `@elegantech/json-api-testing` — spec validators, `expect` matchers and query builders for tests.

## License

Licensed under the [MIT License](./LICENSE).
