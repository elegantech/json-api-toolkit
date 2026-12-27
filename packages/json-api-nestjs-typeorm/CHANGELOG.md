# @elegantech/json-api-nestjs-typeorm

## 0.5.3

### Bug Fixes

- Stop answering `500` to an id in the URL that an integer key could never hold. `/articles/first` and, on PostgreSQL and CockroachDB, `/articles/99999999999999` now answer `404` without running a query, in every operation of `CrudServiceBase`. An id is digits with an optional sign, as in a document, so spellings PostgreSQL converts, such as `+1` or `0x1`, answer `404` too. `assertResolvableId` checks the same, and takes the `EntityManager` as an optional third argument to know the size of the column. ([`a9be993`](https://github.com/elegantech/json-api-toolkit/commit/a9be99395c10d830bae6847a3f069826da3362c0))

  The code of these errors is `json-api/INVALID_RESOURCE_ID`, and the `detail` gives the reason, so a client can tell an id it built wrong, such as `undefined`, from a resource that does not exist. A malformed id of a `uuid` key, which already answered `404` with the code `EntityNotFound`, has the new code too.

- Stop ignoring the resources that do not exist in a one-to-many relationship. Naming one got a successful answer and linked nothing, and updating the resource or replacing the relationship also unlinked the members it had. Creating a resource, updating it and adding or replacing the members of the relationship now answer `404` with the code `json-api/RELATED_RESOURCE_NOT_FOUND`, as in a many-to-many, and nothing changes. The same goes for a one-to-one whose foreign key is on the other side. ([`0774a10`](https://github.com/elegantech/json-api-toolkit/commit/0774a104dcf83192494d633324a639d6a6d7f772))

  Creating a resource that links to a missing one through a relation with `cascade` answers that `404` too. It used to insert the missing resource, with the id the client sent.

  Both checks cost a query for each such relationship the document names.

- Stop answering `500` to a relationship with an integer id too large for the key of its resource, such as `{ "type": "tags", "id": "99999999999999" }`. Creating a resource, updating it and adding or replacing the members of a to-many relationship now answer `404` with the code `json-api/RELATED_RESOURCE_NOT_FOUND`, as for any other resource that does not exist. A `DELETE` to a to-many relationship takes such a member as already missing and succeeds. ([`c85cf8e`](https://github.com/elegantech/json-api-toolkit/commit/c85cf8e194ebf3f08158830c31133453437dde06))

## 0.5.2

### Bug Fixes

- Stop answering `500` to a to-many relationship with a member that is already linked. A `POST` to a many-to-many relationship now links the members that are missing and succeeds when all of them are there. Naming a soft-deleted member that is still linked no longer fails either, in a `POST` or in an update. ([`df16ef0`](https://github.com/elegantech/json-api-toolkit/commit/df16ef00a770ae187a8276cdccce64f9013f9ef6))
- Stop removing the members of a to-many relationship when its replacement is refused. A `PATCH` to the relationship that names a resource that does not exist already answered `404`, but the members it had were gone. The replacement now runs in a transaction, so a refused one changes nothing. ([`9263315`](https://github.com/elegantech/json-api-toolkit/commit/9263315cc279d9b8bb6b441325e64899787cfec0))

## 0.5.1

### Documentation

- Shorten the README to a landing page: what the package does, how to install it and a quick start. The guides it held are now in the documentation site, at https://elegantech.github.io/json-api-toolkit/. ([`d989dbf`](https://github.com/elegantech/json-api-toolkit/commit/d989dbff1f19aac2f937fda20cc0fac10deb451a))

### Dependencies

- @elegantech/json-api-core@0.5.1

## 0.5.0

### Bug Fixes

- Stop declaring support for versions the package does not work with. `@nestjs/swagger` 11.4.0 to 11.4.3 lack an export it imports, so the lowest one is now 11.4.4. `@nestjs/common` and `@nestjs/core` start at 11.0.2 and 12.0.2, the first releases of each major that pass the test suite. Node.js starts at 24.11.0, which TypeORM already required. ([`f07641a`](https://github.com/elegantech/json-api-toolkit/commit/f07641a60503319c13ff475eb1e434599904495e))

## 0.4.0

### Bug Fixes

- Give `filter` parameters names the specification allows. In a URL, dots nest and the second brackets hold the operator, without a `$`: `filter[age][gte]=18`, `filter[author.name][ilike]=jane`, `filter[or][0][status]=active`. The previous names, such as `filter[age][$gte]` and `filter[author][name]`, now answer `400` with the right spelling. `JsonApiModule.forRoot({ legacyFilterNames: true })` accepts both forms while clients move, until 1.0. `source.parameter` and the OpenAPI document use the new names, and filters built in code keep their `$` operators. ([`d2ae4e7`](https://github.com/elegantech/json-api-toolkit/commit/d2ae4e7bc4c5e259156ef4cab835a19295a74521))
- Apply the filters outside `or` to every group. `filter[a]=1&filter[or][0][b]=2&filter[or][1][c]=3` now means `a = 1 AND (b = 2 OR c = 3)`; it used to mean `a = 1 OR b = 2 OR c = 3`, so a group reached rows the other filters ruled out, including the ones `assertRequiredFilters` demands. A client that relied on the alternative moves that condition into a group of its own. Filters built in code with `$or` change the same way. ([`9555294`](https://github.com/elegantech/json-api-toolkit/commit/9555294792be1a1367ac4e9d6365224ce9e619e3))

### Dependencies

- @elegantech/json-api-core@0.4.0

## 0.3.1

### Bug Fixes

- Stop answering `500` to a relationship with a resource that does not exist. A create, an update and a write to a to-many relationship now answer `404`, with one error for each missing resource: code `json-api/RELATED_RESOURCE_NOT_FOUND` and `source.pointer` at the `id` that names it. A foreign key that fails for any other reason, such as a delete of a resource others still reference, is still a `500`. ([`ed25fdc`](https://github.com/elegantech/json-api-toolkit/commit/ed25fdca02db934768bacf4fb2e767a59a9cfa07))

## 0.3.0

### Features

- Add a type argument to `getJsonApiCreateDto` and `getJsonApiUpdateDto` that types the `data` a handler reads from the body, so `body.data.attributes` and `body.data.relationships` no longer need a cast. The document it generates does not change, and leaving the argument out keeps the previous type. ([`7a91927`](https://github.com/elegantech/json-api-toolkit/commit/7a91927945a2b16a4e10705453a01faf79792fa7))

## 0.2.0

### Bug Fixes

- Stop dropping the id a client sends to create a resource. A `POST` whose resource object carried an `id` answered `201` and created the resource under another one; it now answers `403`, code `json-api/CLIENT_GENERATED_ID`, with `source.pointer` at `/data/id`. The create document no longer documents an `id`, and `CrudServiceBase.create` refuses one too. ([`f848574`](https://github.com/elegantech/json-api-toolkit/commit/f848574340a56aa738bdc4a64c11aa6b370d10d6))
- Stop accepting write documents meant for another resource. A `type` the endpoint does not serve answered `422`, and an update whose `data.id` was not the id of the resource it updates answered `200` and updated the resource in the URL; both now answer `409`, with `source.pointer` at `/data/type` or `/data/id`. A resource object without `type` took the endpoint's, and an update without `id` went through; both are now refused with `422`. The identifiers inside `relationships` are unchanged. The `data` of the generated documents is now a `JsonApiResourceObjectDto`, built by `buildJsonApiResourceObjectDtoClass`, instead of a `JsonApiResourceIdentifierDto`. ([`df382d8`](https://github.com/elegantech/json-api-toolkit/commit/df382d8368dc06e43e466af7b3a6c864beef70d7))
- Stop rejecting integer ids in request documents. Every id had to be a UUID, so a resource with an integer key could not be updated with a valid document, and no relationship could point at it. Ids now follow the primary key of their resource: a UUID for a `uuid` column, an integer written as a string for an integer one, any non-empty string otherwise. The OpenAPI schemas say the same. ([`f736876`](https://github.com/elegantech/json-api-toolkit/commit/f7368763a9a3632ce8c8bf47612b9fbd962b5947))
- Stop answering `500` to sparse fieldsets when the query DTO is imported as a type. `@JsonApiCollectionQueryParams` and `@JsonApiResourceQueryParams` took the class to validate from the decorator metadata, which holds `Object` for a class imported with `import type`, so the query reached the handler neither validated nor transformed: `fields` and an invalid `page` answered `500`, and unknown parameters were ignored. They now validate against `JsonApiQueryParamsDto` and `JsonApiSingleQueryParamsDto` in that case, and a subclass declared on the parameter is still used as is. ([`5510f4b`](https://github.com/elegantech/json-api-toolkit/commit/5510f4b09e660b7729720e8fe28d4ef1fae85635))

### Code Refactoring

- Remove `normalizeLegacyBody` from `/utils` and the legacy body types from `/types`. Nothing in the package used them: a request body has to be a JSON:API document, or a raw one declared with `@JsonApiRawBody()`. ([`f39810f`](https://github.com/elegantech/json-api-toolkit/commit/f39810f5bf17fd48b9d280581ed092cfaf25ebaf))

### Dependencies

- @elegantech/json-api-core@0.2.0

## 0.1.1

### Other Changes

- Add `keywords`, `author`, `homepage` and `bugs` to the package manifest. ([`43c3716`](https://github.com/elegantech/json-api-toolkit/commit/43c371640154aae19419622f1130423d2e115886))

### Dependencies

- @elegantech/json-api-core@0.1.1

## 0.1.0

### Features

- Initial release of the JSON:API 1.1 server for NestJS 11/12 and TypeORM. ([`321707c`](https://github.com/elegantech/json-api-toolkit/commit/321707c8d79e39c32bce9eb2a2efed8375625795))

  - `@JsonApiResource` and its field decorators on any `@Entity()` class, with no base class to extend.
  - Serialization of resources, relationships and included resources.
  - Query-string translation to TypeORM with strict validation: the `$` filter dialect, sorting, pagination, includes and sparse fieldsets.
  - OpenAPI DTOs generated at runtime.
  - JSON:API error documents for validation, routing and server errors.
  - Content negotiation, with `406` and `415` responses.
  - Optional CRUD bases.

### Dependencies

- @elegantech/json-api-core@0.1.0
