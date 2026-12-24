# @elegantech/json-api-core

Framework-agnostic [JSON:API](https://jsonapi.org) building blocks: TypeScript types for documents, resources and errors, spec constants, JSON Pointer utilities — plus the Elegant toolkit **filter dialect** (the operators used by the server and client packages).

**Zero runtime dependencies.** This package is pure TypeScript; server implementations, test helpers and clients all build on it.

## Install

```sh
pnpm add @elegantech/json-api-core
```

Requires Node.js >= 24.

## What's inside

Every sub-path is also re-exported from the package root.

- `@elegantech/json-api-core/types` — document shapes (`IJsonApiSingleResponse`, `IJsonApiMultipleResponse`, `IJsonApiResourceData`, relationships, links), `ResourceClass` / `ClassType` constructor types.
- `@elegantech/json-api-core/resource` — `JsonApiResourceMetadata`, the normalized per-resource configuration model attached by framework decorators.
- `@elegantech/json-api-core/errors` — `IJsonApiError`, `IJsonApiErrorsResponse`, `IJsonApiErrorSource`.
- `@elegantech/json-api-core/query` — the filter dialect: `FILTER_OPERATORS`, `FilterOp`, `parseFilterParameters` (the filter of a URL as the structure the toolkit reads), `formatFilterParameter` (its inverse for one condition), grammar predicates (`isValidJsonApiFilter`, `isOperatorObject`, `isPlainObject`), sparse-fieldset / filter param types.
- `@elegantech/json-api-core/utils` — `buildMeta` / `buildOpenEndedPageMeta` (pagination meta, with a known total or with `hasNextPage` alone), RFC 6901 JSON Pointer helpers, media-type check, soft-delete filter splitter, `toOneRelationshipId` (the id a to-one linkage names).

Constants: `JSON_API_MEDIA_TYPE` (`application/vnd.api+json`), `DEFAULT_PAGE_SIZE`, and JSON:API version constants (`JsonApiVersion`, `JSON_API_VERSION_DEFAULT` = `1.1`).

## The filter dialect (not part of the JSON:API spec)

The JSON:API specification deliberately leaves filtering strategies to implementations. This toolkit standardizes one, with [parameter names the specification allows](https://jsonapi.org/format/1.1/#query-parameters-families): the first brackets hold the path of a field, with dots between its names, and the second ones an operator.

```text
?filter[title][ilike]=hello
?filter[age][between]=18,65
?filter[author.name]=Jane            # through a relation
?filter[or][0][status]=active&filter[or][1][author.name][ilike]=jane
?filter[tags][arrayContains]=a,b     # Postgres array columns
?filter[data][valueInAnyKeyIlike]=x  # Postgres jsonb dictionaries
```

Every condition must hold, including several on the same field: `?filter[age][gte]=18&filter[age][lte]=65` is a range, and a contradictory pair matches nothing. `or` is the only way to make conditions alternatives. Its number says which group a condition belongs to: a row has to meet every condition of at least one group, and every condition outside them.

```text
?filter[tenant]=7&filter[or][0][status]=active&filter[or][0][age][gte]=18&filter[or][1][role]=admin
# tenant = 7 AND ((status = active AND age >= 18) OR role = admin)
```

Operators: `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `in`, `between`, `isnull`, `arrayContains`, `arrayOverlap`, `valueInAnyKeyEq`, `valueInAnyKeyLike`, `valueInAnyKeyIlike`.

The position tells an operator from a field, so no field name is reserved: `filter[gte][gte]=18` compares a field called `gte`. `filter[or]` is a group only when a number and a field follow it; `filter[or]=x` and `filter[or][eq]=x` compare a field called `or`.

**In code, a filter is an object**, where nothing but the name tells an operator from a field: operators and groups take a `$`, and relations nest. `parseFilterParameters` translates what `qs` makes of a URL into it, and returns an error with the right spelling for each parameter whose name is not valid:

```ts
import { parseFilterParameters } from '@elegantech/json-api-core/query';

parseFilterParameters({ 'author.name': { ilike: 'jane' }, or: [{ status: 'active' }] });
// { filter: { author: { name: { $ilike: 'jane' } }, $or: [{ status: 'active' }] }, errors: [] }

parseFilterParameters({ age: { $gte: '18' } }).errors;
// [{ parameter: 'filter[age][$gte]', detail: 'Write this parameter as "filter[age][gte]".' }]
```

Earlier versions put that structure in the URL as is (`filter[age][$gte]`, `filter[author][name]`, `filter[$or][0][status]`). `{ legacyNames: true }` accepts those names too, until 1.0.

## Related packages

- `@elegantech/json-api-nestjs-typeorm` — the NestJS 11/12 + TypeORM server implementation.
- `@elegantech/json-api-testing` — spec validators, `expect` matchers and query builders for tests.

## License

Licensed under the [MIT License](./LICENSE).
