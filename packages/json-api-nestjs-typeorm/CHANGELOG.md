# @elegantech/json-api-nestjs-typeorm

## 0.11.1

### Documentation

- State the version that added each exported declaration with `@since` in its docblock, so an editor shows it where the declaration is used. A member added after its declaration, such as an option of the module or an error code, carries its own. ([`34d8b8f`](https://github.com/elegantech/json-api-toolkit/commit/34d8b8f9dfe16242cba01784b411d907600bc500))

### Dependencies

- @elegantech/json-api-core@0.11.1

## 0.11.0

### Bug Fixes

- Answer `200` with `null` as primary data when a fetch finds no resource. A `GET` handler that returned `null`, such as the one of the related resource of an empty to-one relationship, answered `204` with no body. A `GET` sent with `Prefer: return=minimal` answered `204` too, even when the resource existed: the preference now applies to writes alone. ([`85a6595`](https://github.com/elegantech/json-api-toolkit/commit/85a65955ba63ec6ca0b44855bc44cae4250b88d7))

  A client that took the `204` of a `GET` to mean that there was no resource now gets a `200`, and reads `data: null` from its document. One that sent `Prefer: return=minimal` with a `GET` now gets the resource all the same. In the backend, a test that expected that `204` now expects the `200` and its document.

## 0.10.0

### Bug Fixes

- Answer `400` to a query parameter a route does not read, with the code `json-api/UNSUPPORTED_QUERY_PARAMETER` and the parameter in `source.parameter`. A parameter the class of the query does not declare, such as an unknown one or `sort` for a single resource, answered `422` with the code `whitelistValidation`. A route whose handler declares no query, such as the relationship ones, ignored every parameter, and now refuses them. A parameter the route reads, with a value that is wrong, is still a `422`. ([`8252081`](https://github.com/elegantech/json-api-toolkit/commit/8252081d9bcdcae6ac88060ca2f6eb5906e1ec80))

  In a client: drop the parameters a route used to ignore, which now fail, and tell this error by the new status and code where it was told by `422` or `whitelistValidation`.

  In a backend: a route that has to keep taking parameters declares them in its handler, with `@JsonApiCollectionQueryParams()`, `@JsonApiResourceQueryParams()` or a `@Query()` of its own class. That includes a handler that read the query some other way, such as from the request. A test that expected the `422` expects the `400`.

## 0.9.0

### Bug Fixes

- Refuse the JSON:API media type written with a parameter it does not allow. A body sent as `application/vnd.api+json; charset=utf-8`, or with an `ext`, now answers `415`. An `Accept` whose JSON:API entries all have such a parameter, ask for an extension or are weighed `q=0` answers `406`. They were all served. The `detail` of the error names the parameter, a `profile` is still accepted and ignored, and a `Content-Type` that names two media types answers `415` where it was a server error. ([`8566767`](https://github.com/elegantech/json-api-toolkit/commit/8566767a2625da99d6468a79fa68ff4f8ee599e2))

  Some HTTP clients add `charset=utf-8` to a JSON body on their own, and get the `415` on every write. Remove the parameter in the client, or let the application read past it with `JsonApiModule.forRoot({ negotiation: { ignoreCharset: true } })`: an application does not conform to JSON:API while that option is on.

- Send the JSON:API media type with no `charset` on `@nestjs/platform-express`. Express added `; charset=utf-8` to the `Content-Type` of every response, and JSON:API allows no parameter other than `ext` and `profile`. Data and errors are now labelled `application/vnd.api+json` alone, as they already were on `@nestjs/platform-node`. ([`34e342b`](https://github.com/elegantech/json-api-toolkit/commit/34e342b333dc0827397090b50d915fd86ccde129))

  A client that compared the whole header with the old value compares it with the media type alone.

### Dependencies

- @elegantech/json-api-core@0.9.0

## 0.8.0

### Bug Fixes

- Load the `include` paths that return to a resource type they have been through. `include=author.articles` and the `parent` of a category were dropped without an error: they are now loaded and their resources included, and the OpenAPI document lists them. ([`edbaf16`](https://github.com/elegantech/json-api-toolkit/commit/edbaf1683dc48d6f9ea2ed1d8edc6cf7293dc4fc))

  An `include` path chains up to three relationships, as in `comments.author.avatar`. A longer one answers `400`; it used to be loaded as long as no resource type came up twice.

- Build `included` from the `include` of the request. A request that sends `include` gets the member even when it is empty, with the resources its paths name and no other. A resource that two paths reach carries the relationships of both, so what hangs from the second one is no longer missing. A request without `include` is answered as before. ([`2246917`](https://github.com/elegantech/json-api-toolkit/commit/22469170da8bd25bed190e44daea4dd68819819d))

  A relation the server loads on its own, such as an eager one, is no longer included when the request has an `include` that does not name it: a client that reads such a resource adds its path to the `include`. Its linkage is still among the `relationships`.

  A to-one relationship that is loaded and empty links to `null`, where it used to be left out.

## 0.7.0

### Bug Fixes

- Leave out the relationships a sparse fieldset does not name. `fields[articles]=title` answered the title and every relationship of the article that was loaded; a relationship is now served only when the fieldset names it, in `data` and in `included` alike. ([`581a43e`](https://github.com/elegantech/json-api-toolkit/commit/581a43e07091eb54507ea74531ba0a1a1cd05600))

  A client that reads a relationship adds its name to the fieldset of that type, as in `fields[articles]=title,author`. Asking for the resource with `include` keeps it in `included` and does not bring the relationship back, and a type with no fieldset is served whole, as before. The `fields` values of the OpenAPI document list the relationships.

  `JsonApiModule.forRoot({ legacySparseFieldsets: true })` keeps serving them, for an application whose released clients read relationships their fieldset does not name. It will be removed in 1.0.

  A fieldset that names a relationship no longer loads every column of the resource: the query selects the columns it names, and the foreign key a to-one relationship reads its linkage from.

## 0.6.0

### Bug Fixes

- Stop answering `500` to a filter with a value its column cannot hold. `filter[id]=first`, `filter[createdAt][gte]=nope` and the like now answer `422`, with the parameter in `source.parameter` and the reason in `detail`. The code is the one the validation of a body gives to the same mistake: `isInt`, `isNumber`, `isBoolean`, `isEnum`, `isIso8601`, `isJson` or `isArray`, next to the current `isUuid`. `like` and `ilike` on a column that is not text answer `422` too. ([`8a94776`](https://github.com/elegantech/json-api-toolkit/commit/8a9477608d57239ffd374cc804f3c8a7b7d6fec7))

  Some values PostgreSQL converts are refused as well: dates that are not ISO 8601, such as `today` or `12/27/2026`, booleans other than `true`, `false`, `1` and `0`, and integers that are not written in digits, such as `5.0`. `isnull` takes only those four booleans; any other value used to count as `false`.

  `buildWhere`, `buildFindManyOptions` and `buildFindOneOptions` take the `EntityManager` as an optional last argument, to know how large a number each column can hold. `CrudServiceBase` passes it.

- Ignore the members JSON:API tells a server to ignore, instead of answering `422`. The ones it does not define are dropped from the document, the resource object, the relationships and the identifiers before the handler runs, and so are the @-members, also among the attributes. An `included` and the `lid` of a resource are accepted and have no effect. An attribute or a relationship the resource does not have is still a `422`, and the documents written by hand keep refusing what they do not declare. ([`25bd1d2`](https://github.com/elegantech/json-api-toolkit/commit/25bd1d27d07da1438b0e987047a36246592d237f))

  `JsonApiModule.forRoot({ validation: { refuseUnknownMembers: true } })` answers `422` to the members JSON:API does not define, to catch a misspelled `attributes` while a client is being developed.

  A relationship that names a resource only by its `lid` has a code of its own, `json-api/UNSUPPORTED_LOCAL_ID`. The errors of a relationship route point at the right place: `/data/0/id`, and no longer `/data/attributes/data/0/id`.

- Answer `403` to a field the resource serves and clients cannot write, with the code `json-api/READ_ONLY_FIELD` and the field in `source.pointer`. It answered the `422` of a field that does not exist. That goes for the columns TypeORM maintains, the fields declared `readOnly` and the ones the options of a write document leave out, both when creating a resource and when updating it. One that is also `hidden` is still a `422`, so the answer does not reveal it. ([`a02e948`](https://github.com/elegantech/json-api-toolkit/commit/a02e94875edad9ef0af8aaf8df2ef8e043c9fbaa))

  A document with a `403` and a `422` now answers `400` with every error, each with its own `status`. An id generated by the client used to hide the rest of the errors.

- Stop filtering by a different value than the one the client sent. A value that looked like a number was converted to one before looking at the type of its column, so `filter[title]=007` returned the resource titled `7` and not the one titled `007`, and a `bigint` lost its last digits. Each value is now read for the type of its column: text columns, enums, text arrays and `jsonb` dictionaries compare the text as it came, including `null` and `true`, and large integers and decimals keep every digit. ([`197136f`](https://github.com/elegantech/json-api-toolkit/commit/197136f837601cb86e684509f37d4b610b926d68))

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
