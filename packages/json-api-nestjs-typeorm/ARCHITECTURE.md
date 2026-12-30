# Architecture

Internal layering of `@elegantech/json-api-nestjs-typeorm`. These seams encode a future option to split the TypeORM half into its own package — keep them clean.

## Layers

### `src/entity/` — pure TypeORM introspection

May import only `typeorm`, `class-validator`, and types from `@elegantech/json-api-core`. **Never `@nestjs/*`.** It reads TypeORM's `getMetadataArgsStorage()` and class-validator's metadata storage directly, so it works without a Nest application context. This directory is the future home of a hypothetical `@elegantech/json-api-typeorm` package.

### `src/query/` and `src/base/` — TypeORM + core, minimal Nest touch-points

Query translation (`buildFindManyOptions` / `buildFindOneOptions`) and the CRUD bases (`CrudServiceBase` / `CrudControllerBase`) are TypeORM + core logic. Their only Nest touch-points are currently exactly:

- `HttpStatus` (`@nestjs/common`) — status codes on error envelopes.
- `Reflector` (`@nestjs/core`) — reading `@JsonApiResource` metadata (the decorator is built on `Reflector.createDecorator`).
- Nest exception classes — `BadRequestException` in `CrudServiceBase`.
- `JsonApiHttpException` (`src/errors/`) — extends Nest's `HttpException`.

These are what a future package split would need to abstract away. They must not grow without prior discussion.

### Everything else — the Nest + Swagger layer

`src/decorators/`, `src/dto/`, `src/interceptors/`, `src/filters/`, `src/pipes/`, `src/guards/`, `src/validators/`, `src/utils/`, and `src/json-api.module.ts` depend freely on `@nestjs/common`, `@nestjs/core`, `@nestjs/swagger`, and Express types. This layer stays in this package under any split scenario.

## No consumer inheritance contract

Consumers do not extend any base entity class: any `@Entity()` class decorated with `@JsonApiResource` works. The discriminator between TypeORM entities and plain resource classes is `isTypeOrmEntityClass` (`src/entity/`), a query against TypeORM's metadata-args storage — not duck-typing on inherited statics.

## ORM-managed columns

Columns whose value TypeORM maintains — `@CreateDateColumn`, `@UpdateDateColumn`, `@DeleteDateColumn`, `@VersionColumn` — are recognised by their column `mode`: they appear in responses, documented `readOnly`, and are refused by the create and update documents, so sending one is a 403 rather than a value silently dropped. Two questions, deliberately kept apart and answered in different places:

- **May a client write it?** `ORM_MANAGED_COLUMN_MODES` in `resolveJsonApiFieldAccess` (`src/utils/json-api-field-access.ts`). Single source of truth for the whole package, because every surface asks the resolver rather than the column mode. Adding a new managed mode means extending that set and nothing else.
- **How does it document?** `isManagedDateColumnMode` (`src/dto/json-api-dto-factory.ts`). The three timestamps document as `date-time` strings, `version` as an integer. Extend it only when the new mode carries a timestamp.

The factory kept a second copy of the first list until the read/write split removed the need for it — and with it the possibility of a mode being unwritable in one file and writable in the other.

## Documents: create, update, resource object

`src/dto/json-api-dto-factory.ts` builds three documents per resource, each from its own registry and under its own generated schema names (`ArticleCreateAttributesDto`, `ArticleUpdateAttributesDto`, `ArticleAttributesDto`): `getJsonApiCreateDto` (`POST` body), `getJsonApiUpdateDto` (`PATCH` body) and `getJsonApiResourceObjectDto` (the served `data`, no options — the whole entity). The names must differ because Swagger indexes schemas by class name: when the create and the update generated classes shared one, an operation ended up documented with the other's body.

The two write documents take their static type from the caller (`getJsonApiCreateDto<TDocument>`), because nothing in the entity's type says what a document accepts: that depends on decorator metadata and on the options of the call. The factory asserts the generated class to `TDocument` and checks nothing, so a declared member the document refuses compiles and is still a 422.

The split is also what makes a write whitelist meaningful — an update declaring `relationships: []` accepts no relationship at all, and the pipe's `whitelist` strips anything absent from the document before `CrudServiceBase` sees it. That is the only place deciding what an update may change; the service applies everything that reaches it.

The three documents differ in **content**, not only in name: `buildAttributesDto` takes the document kind and declares an attribute only where its resolved access allows it — `readable` on the resource object, `creatable` on the create document, `updatable` on the update one (see [Field access model](#field-access-model-jsonapiresourcefield)). Two consequences worth knowing: `rejectNullOnNonNullableColumns` runs on the write documents only, since it narrows a validation condition and nothing validates a response; and the generated schema names must stay distinct, which they already were — the three shapes are now genuinely different, so a collision would document one operation with another's body.

They also differ in what they **demand**: the update document makes every attribute it declares omittable (`omitMissingAttributesInUpdate`), because JSON:API reads an attribute missing from a `PATCH` as unchanged and `CrudServiceBase.update` already skips `undefined`. Until then the update inherited the entity's validators untouched, so a `PATCH` had to carry every attribute the entity requires on create. It _adds_ a `@ValidateIf(value !== undefined)` where `rejectNullOnNonNullableColumns` has to _replace_ `@IsOptional()`'s condition: class-validator ANDs conditionals, so the added one only means "skip it when missing" — a sent attribute is validated as on create, and `null` on a `NOT NULL` column is still refused.

The `data` of each document is a resource object, built by `buildJsonApiResourceObjectDtoClass` on `JsonApiResourceObjectDto`, not an identifier with more members. An identifier inside a relationship takes the relationship's `type` when it leaves it out, and another type there is a 422. A resource object must name its `type`, and another one is a conflict: its `MatchesResourceType` carries a `409` in the decorator's `context`, the errors mapper copies it onto the error, and the validation pipe answers `409` with those errors alone. Its `id` is required everywhere but in the create document, which refuses it with a `403` in the same `context` and leaves it out of the schema; it still declares the member, or the pipe would refuse it as an unknown one with a `422`. It cannot extend the identifier class: class-validator applies the decorators of a parent class along with those of a subclass, so the subclass would keep the identifier's `@IsOptional()`, and the identifier's default would fill a missing `type`. The document cannot tell whether the `id` of an update is the one of the resource; `CrudServiceBase.update` compares it with the id the route resolved, and `CrudServiceBase.create` refuses an id for a body that reaches it without the create document.

## Filter names: one form in the URL, another in code

`parseFilterParameters` (core) turns the names of a URL into the `$` structure before validation, and everything after it knows only that structure. A URL tells an operator from a field by its position, because `$` is not allowed in a parameter; an object has no positions, so there the `$` has to stay.

**The translation runs once per request**, because its result has the names it refuses. `JsonApiModuleValidationPipe`, the global pipe of the module, does it for every query whose class it can see. `JsonApiQueryParamsPipe`, behind the query-params decorators, does it only when that one did not: the class is missing from the metadata or does not mark its `filter` with `@IsJsonApiFilter()`, or the application does not import the module, which it reads from `ApplicationConfig`. An application that imports both `JsonApiModule` and `JsonApiModule.forRoot()` has two of those global pipes, because they are two modules to Nest: the first one translates, and `legacyFilterNames` is on when either of them has it. Nothing marks the query as translated, because the application's own global pipes run between the two and copy it. That is also why `JsonApiValidationPipe` does not translate: an application may register more of them.

The decorators pass the class of their pipe and not an instance, so that Nest injects the options of the module into it.

A path becomes one nested object per name, and `class-transformer`, the validation and `buildWhere` recurse through them, so `parseFilterParameters` refuses one of more than 20 names: thousands of them fit in a URL and would overflow the stack.

## Media type parameters are the guard's to refuse

`includesJsonApiMediaType` says whether a header names the media type, parameters aside, and stays that way: it also reads what a route produces and the header of a response, where a parameter decides nothing. The rules about parameters are `findJsonApiContentTypeDefect` and `findJsonApiAcceptDefect`, in core, and `JsonApiIncomingHeadersGuard` is the only one that asks them, after the validation of the headers let a header through, so each header answers with one error.

`JsonApiInterceptor` keeps the loose reading to decide whether a request speaks JSON:API at all. Under `@JsonApiController` the guard has refused before it runs; on any other route there is no negotiation, and a response is formatted for whoever names the media type.

`ignoreCharset` is not a `legacy` option. What it reads past comes from HTTP clients that add the parameter on their own, which no version of this package will end, so it stays with the other `negotiation` options.

## The media type of a response is corrected as its headers are written

JSON:API allows no parameter on its media type other than `ext` and `profile`, and Express adds `charset=utf-8` to every string body inside `res.send()`: after the interceptor and the filters have set the header, with nothing of this package left to run. `sendWithoutCharset` therefore wraps `writeHead` on the response, which Node calls even when a response just ends, and removes the parameter there. The interceptor asks for it on what it formats and `replyWithErrors` on every errors document; a route under `@Produces()` is never touched, and neither is a response that ends up labelled with another media type.

## A fetch always answers with a document

`JsonApiInterceptor` answers `204` to a handler that returns nothing, and to `Prefer: return=minimal`. Both are about writes: for a `GET` or a `HEAD` it builds the document with `null` as primary data instead, which is how JSON:API answers a fetch that succeeds and finds no resource, and it does not read the preference. The `404` of a resource that does not exist is not decided here: the service throws it before there is anything to format.

## Query parameters a route does not read: two places refuse them

JSON:API answers `400` to a query parameter an endpoint does not support, and `422` is for one it reads with a value that is wrong. Which of the two a parameter is depends on what the handler declares, so two places decide.

**`JsonApiValidationPipe`, for a handler that takes the whole query.** Its class lists the parameters, and class-validator reports the others as members that should not exist. For a query, the pipe turns those into `json-api/UNSUPPORTED_QUERY_PARAMETER`. The exception is a `400` when any error has that code: it is told by its code and not by its status, because `errorStatus` can give every error of a validation a status of the application's choice.

**`JsonApiQueryParametersGuard`, for the rest.** A handler with no `@Query()` was reached by no pipe, and its route ignored every parameter. The guard reads the arguments NestJS recorded for the handler: none means every parameter is refused, and `@Query('name')` ones mean those names are read. An argument that takes the whole query sends the question back to the pipes. The route decorators attach it next to the operation metadata, so a route gets it with or without `@JsonApiController` and `JsonApiModule`. It names the metadata key and the kind of a query argument itself, instead of importing them from inside `@nestjs/common`, and a spec checks both against the ones of NestJS.

## Include paths: a length limit, no cycle detection

`buildRelations` loads every path a client writes, also one that returns to a resource type it has been through: `author.articles`, or the `parent` of a category. Such a path leads to other resources, and the document can hold them, because the serializer tells the resources of `included` apart by type and id and has seen the primary data first.

Earlier versions dropped those paths without an error, which also bounded a path by the number of entity classes. `MAX_INCLUDE_DEPTH` bounds it now: without it, `parent.parent.parent…` asks for one join per segment. The OpenAPI document lists the paths one level short of that limit (`DOCUMENTED_INCLUDE_DEPTH`), because each level multiplies the entries of every route by the relations of the resources it reaches.

## `included`: what the request names, or what is loaded

`JsonApiInterceptor` builds `included` in one of two ways, and what decides is whether the request has an `include`, even an empty one.

**With `include`, it walks the paths of the request** over the entities, and nothing else: a relation loaded by other means, such as an eager one, keeps its linkage and stays out of `included`. The member is always there, empty or not. TypeORM loads one entity per path for a resource that two paths reach, or that a path returns to among the primary data, and each one carries the relations of its own path alone. So the walk does not stop at a resource it has seen: its resource object takes the relationships of every one of those entities, and the rest of each path goes on from each. Stopping there left out what hung from the second entity, and including it without merging the relationships would break full linkage.

**Without `include`, it walks every loaded relation**, which is how eager relations are included by default. There a resource is walked once, because nothing else stops a graph built by hand that returns to itself.

**A to-one relationship links to `null` only when it was loaded and is empty.** TypeORM sets `null` where a join found no row and leaves the property out where it did not look, and the serializer reads that difference. One that was not loaded and has no foreign key to read is left out of `relationships`.

## Sparse fieldsets: the serializer decides, the query saves work

A fieldset names attributes and relationships, and it is applied in two places that do not depend on each other.

**The serializer applies it.** `JsonApiInterceptor` leaves out of a resource object every attribute and every relationship its fieldset does not name, in `data` and in `included` alike. It never takes a resource out of `included`: what `include` loaded is served even when no relationship links to it any more, which is [the exception to full linkage](https://jsonapi.org/format/1.1/#document-compound-documents) the specification makes.

**The query only saves work.** `buildSelect` narrows the SQL `select` to what the fieldset names, and loads the full row whenever it cannot tell what the row has to carry. A to-one relationship whose linkage is read from a column adds that column, `<relation>Id`: `getToOneLinkageKey` is the one place that names it, for the serializer and for the query. One that `include` or an eager relation loads needs nothing from the row. The full row is loaded for a name with no column, such as a computed attribute, and for a to-one relationship mirrored by a `@RelationId` with no column of its own, which TypeORM only fills from the full row.

**`legacySparseFieldsets` turns the first half off for the relationships**, as earlier versions behaved. The interceptor reads it the way the pipes read `legacyFilterNames`: it is on when any `JsonApiInterceptor` among the global interceptors has it, because an application that imports both `JsonApiModule` and `JsonApiModule.forRoot()` has two, and the last one to run formats the response. The query does not know the option. Earlier versions loaded the full row for a fieldset that names a relationship, and so served the linkage of the others from their foreign keys; with the option on, such a fieldset now brings the foreign keys it names and no other.

## Field access model (`@JsonApiResourceField`)

Where a resource states, once, what may be read, what may be written and what may be queried. `IJsonApiResourceFieldOptions` / `IJsonApiFieldAccess` (core, `src/resource/`) are the declaration and the resolved shape; `@JsonApiResourceField` (`src/decorators/`) attaches the declaration; `resolveJsonApiFieldAccess` (`src/utils/`) combines it with what TypeORM already knows — this is where the ORM introspection of `src/entity/` meets the Nest-side decorator metadata. Four surfaces consume the result: `buildAttributesDto` / `buildRelationshipsDto` (`src/dto/json-api-dto-factory.ts`) turn it into three different documents, `JsonApiInterceptor` (`src/interceptors/`) drops unreadable fields from every serialized resource, `buildJsonApiQueryParamsDecorators` (`src/decorators/json-api-query-params.helper.ts`) builds one enum per axis, and `buildWhere` / `buildOrder` / `buildRelations` (`src/query/`) refuse what the enums do not offer.

**Attributes and relationships alike.** A relation is a field of the resource, so it resolves through the same three axes and the same decorator — no second vocabulary, no relationship-specific option. What each axis means on a relation:

- `readable` governs the entire read surface at once: the linkage under `relationships`, the related resource objects in `included`, and whether `?include` accepts the relation at all. The refusal is enforced **per segment** of a dotted path, so `include=author.credentials` cannot reach through `author` into what the target resource declines to serve — and a refused segment is reported exactly like an unknown one, which is what keeps the error from disclosing that the relation exists. The interceptor checks the same permission independently, by property name rather than by value: `?include` is not the only way a relation gets loaded (an eager relation, or a service running its own query), and without that check a hidden relation would ship its full resource object in `included`.
- `creatable` / `updatable` govern whether the write document declares the relation, which is what makes `readOnly: 'onUpdate'` mean "pointed once at creation, immutable afterwards" for a relation too. Enforcement is the same 403 as for attributes, and real rather than documentary: `Nested` attaches `IsObject` + `ValidateNested` + `Type` alongside `@ApiProperty`, so every relationship member is validated.

  This is the class-DTO branch of `JsonApiValidationPipe`, which is what the generated documents are. A route that supplies its own **Standard Schema** takes the other branch and never reaches them, so field access constrains nothing there — the schema is the whole contract, by design. The read axes are unaffected either way: serialization and the query surface never consult a body schema.

- `filterable` / `sortable` were already enforced per segment by the query walk; nothing changed there.

`buildRelationshipsDtoFromMap` is the one path with no access check, deliberately: it is handed an explicit map of relationship targets and no owning entity to resolve access against, so the map itself is the declaration.

**Declaration.** One property decorator drives every surface, so nothing is repeated across OpenAPI / validation / serialization:

```ts
interface IJsonApiResourceFieldOptions {
  /**
   * Omitted from serialized responses (on a relation: no linkage, no `included`, not includable).
   */
  hidden?: true;
  /**
   * `true` = never writable · `'onUpdate'` = settable on create, immutable afterwards.
   */
  readOnly?: true | 'onUpdate';
  /**
   * Refused in `filter[...]`.
   */
  filterable?: false;
  /**
   * Refused in `sort`.
   */
  sortable?: false;
}
```

Three orthogonal axes — output, input, query surface — mirroring Laravel JSON:API (`hidden()` ⊥ `readOnly()`/`readOnlyOnUpdate()`) and JsonApiDotNetCore (`AllowView` ⊥ `AllowCreate`/`AllowChange` ⊥ `AllowFilter`/`AllowSort`). All absent by default; each axis is a union or a literal so contradictory values fail at compile time, while legitimate combinations stay expressible (`{ hidden: true, readOnly: 'onUpdate' }` = a write-once secret). OpenAPI's `writeOnly` is **derived** (`hidden` + writable), never declared.

**Inheritance: a redeclaration replaces, it does not merge.** The options are stored on the class, so `Reflect.getMetadata` walks the constructor's prototype chain — it returns the _nearest_ declaration and stops. A subclass restating a property its base already declared therefore drops the base's options wholesale: a base `{ readOnly: true }` under a subclass `{ hidden: true }` resolves to hidden-but-writable. That is the decided behaviour, for three reasons. It is how configuration decorators behave elsewhere (TypeORM's `@Column`, JsonApiDotNetCore's `[Attr]`). It keeps the reasoning local — what a subclass declares is what that subclass means, without chasing ancestors. And it is safe, because it can only loosen the _declaration_: ORM auto-detection is applied in a separate pass by `resolveJsonApiFieldAccess` and is never lost, so a redeclaration can never contradict TypeORM. The escape hatch is one line: a subclass that wants the parent's restriction too states both members — `{ hidden: true, readOnly: true }` — which reads completely at the point of declaration.

**Per-document selection.** `buildAttributesDto` receives the document kind and asks `resolveJsonApiFieldAccess` per candidate attribute, declaring it only where the matching permission holds: `readable` on the served resource object, `creatable` on the `POST` document, `updatable` on the `PATCH` one. One rule is applied by the factory rather than the resolver — an attribute with **no column metadata** is not writable, because it has nothing to write to. The resolver cannot apply it: it is handed a bare property name, and on an entity a property without a column is just as likely to be a relation, which _is_ writable through the relationships object. The factory can, because its candidate list is already attributes-only. It is skipped on plain (non-entity) resource classes, where no property has a column and the decorator is the only source of access.

**Derived OpenAPI flags.** Neither flag is ever declared — both fall out of the resolved access. On the resource object, an attribute no write document accepts documents as `readOnly`. On a write document, an attribute that is never served documents as `writeOnly`.

**The 422 and the 403.** `JsonApiValidationPipe` runs with `forbidNonWhitelisted: true`, so a member the write document does not declare answers **422** — code `whitelistValidation`, the offending member itself in `source.pointer` — instead of being stripped from the body behind a `200` that reads as saved. A field the resource serves and the document does not accept is declared all the same, with a constraint that always fails and carries a **403** (`refuseReadOnlyFields`), because the request names something that exists. Which of the two a field gets depends on whether it is `readable`, and not on why the document leaves it out: the client already sees it in the responses, or must not learn that it exists. A document that accepts no attribute or no relationship still validates that member, undocumented, so each thing in it gets its own answer (`nestedUndocumented`).

All the errors go in one answer, and `400` is its status when they do not share one. A `409` is the exception and comes alone: the rest was judged against another resource.

What the spec defines and this layer ignores (`meta`, `links`, `jsonapi`, `included`, the `lid` of the resource) stays tolerated per object through `allowJsonApiMembers` (`src/dto/json-api.common.ts`).

What the spec does not define has to be ignored too, everywhere but among the fields, and class-validator only knows how to refuse or strip everywhere. So the pipe drops those members, and the @-members, before it validates (`dropIgnoredMembers`, `src/utils/json-api-members.ts`). It walks the classes and not the names in the body: the factories mark each generated class with what it describes, so a document written by hand, a class of `relationshipsMap` and the members a subclass declares keep their own contract. Those marks also say that a path of class-validator is already the pointer, with no guess about what is an attribute.

**Serialization.** `JsonApiInterceptor` (`src/interceptors/json-api.interceptor.ts`) drops every attribute whose resolved access is not `readable`, so `hidden` is a runtime statement and not only an OpenAPI one. The resource-level `fieldsExclude` keeps working through the same check: the resolver folds it into `readable`, so both forms are one code path. It runs for every serialized resource object, so `readable` is memoized per resource class **and property name** (a module-level `WeakMap<ResourceClass, Map<string, boolean>>`) — resolving it scans TypeORM's metadata-args storage, while the answer depends only on metadata fixed at class-decoration time. Memoized per property rather than pre-computed as a set of hidden keys, because the serialized attribute keys are already the exact candidate list, and a plain (non-entity) resource class offers no way to enumerate its declared fields up front.

**Query surface.** Each query parameter reflects **its own** axis, all three resolved through the same call in `buildJsonApiQueryParamsDecorators`: the sparse-fieldset enum from `readable`, the `sort` enum from `sortable`, and the `filter` documentation from `filterable` (`filter` has no enum form — its keys are relation paths, `or` groups and operator objects — so its axis is documented in prose). What stays out of the sparse-fieldset enum for structural reasons is unchanged and unrelated to access: the `id` (always returned) and the `@RelationId` FK mirror columns (surfaced as relationship linkage).

The document is documentation; the enforcement is `buildWhere` / `buildOrder` (`src/query/json-api-query-params-to-typeorm.ts`), which answer **400** — the existing `unknownFieldError` shape, same `code`, same `source.parameter` — for a field the resource declares non-filterable or non-sortable. That is deliberately the same answer as for a field the resource does not have: to a client the two are indistinguishable, which is the point, and inventing a status for "exists but refused" would disclose the field. The rule is applied at **every segment** of a dotted path, not only at the leaf: a relation declared `filterable: false` would otherwise be walked straight through by `filter[credentials.id]`, and reporting at the refused segment matches how an unknown segment is already reported.

> **The trade-off, stated as loudly as it deserves: `hidden` is not secrecy.** The three axes are independent, so a field hidden from responses stays filterable and sortable. `filter[passwordHash][like]=a%` is a working oracle over a hidden column, and `sort=passwordHash` leaks its ordering — neither returns the value, both recover it. **A genuinely secret field must declare all three: `{ hidden: true, filterable: false, sortable: false }`.** The independence is the deliberate choice, not an oversight: a resource may hide a column because what it serves is derived from it — a jsonb locale map whose resolved text is what ships — while searching inside it is exactly what the column is for. Making `hidden` imply the query axes would break that case silently.
>
> The resource-level `fieldsExclude` keeps meaning "not serialized" and nothing more, for the same reason plus a harder one: consumers already filter on excluded columns on purpose (a jsonb column searched with the `$valueInAnyKey*` operators while only its resolved text ships), so widening it to the query axes would break working applications with no declaration to fix it.

**Auto-detection, and the rule when it conflicts.** ORM-managed column modes (`createDate`, `updateDate`, `deleteDate`, `version`) and `@Column({ update: false })` set the default, so consumers annotate only what the ORM cannot know; plain (non-entity) resources have no metadata, so the decorator is their only source. The query axes have no auto-detection at all — nothing in a column's metadata says whether a client may search or order by it, so `filterable` / `sortable` are declaration-only. Where an explicit declaration and TypeORM's own metadata meet:

> The API contract may **narrow** what the ORM allows, never **widen** it.

The rule stands, and the chosen API shape makes it hold by construction: the access members carry only restrictions, every default is permissive, and the sources combine restrictively — so "more permissive than the ORM" is not expressible and `resolveJsonApiFieldAccess` needs no widening check. Narrowing stays legitimate and silent (a normal column exposed as `readOnly` — the app writes it, clients do not). The bootstrap error this paragraph once called for is therefore unnecessary, but the reason it was wanted is exactly why the shape was chosen: were widening expressible, TypeORM would omit the column from the `UPDATE` and the API would answer `200` without persisting anything — a silent lie.

**Documentation members.** `description`, `example` / `examples` and `deprecated` ride on the same declaration because they describe the same thing — one field — and every document that declares the field publishes them (`src/dto/json-api-field-documentation.ts`). Three decisions behind the shape:

- **The entity's `@ApiProperty` is not a source.** The attributes DTO is a `PickType` from `@nestjs/mapped-types`, not from `@nestjs/swagger`, precisely so that none of the entity's OpenAPI metadata is copied. The Swagger variant re-applies each parent `@ApiProperty` — which merges rather than replaces, so whatever the factory does not set leaks through: an entity's `readOnly: true` on a creatable column would survive into the `POST` schema — clones the plugin's metadata factory, and registers a refresh hook that re-applies both after `loadPluginMetadata()`, over the factory's own schema. The documents own their schema; documentation reaches them only through the declaration.
- **JSDoc is read lazily, through the plugin.** Comments do not survive compilation, so the CLI plugin is the only possible reader. The `_OPENAPI_METADATA_FACTORY` it hangs on each class is read when Swagger calls the generated class's own factory, not when the document is built: under SWC that metadata only arrives in `loadPluginMetadata()`, at bootstrap. Only `description`, `example` / `examples` and `deprecated` are taken from it. Precedence costs no code: Swagger merges a class's factory _under_ its `@ApiProperty` (`overrideExisting: false`), and the declaration is applied eagerly through `@ApiProperty` while the JSDoc only comes in through the factory. The one rule that does need code is treating `example` and `examples` as a single member, so a field is never published with a declared `example` and the JSDoc's `examples` side by side.
- **Examples are attribute-only.** A relationship's linkage has a fixed shape. The decorator cannot tell an attribute from a relation (`Relation<T>` is a transparent alias), so a declared example on a relation fails when a document is built — for every document of the entity, not only those that declare the relation. A JSDoc `@example` on one is dropped instead, because a comment also serves the code's readers.

Plain resource classes are the exception to "documents own their schema": their responses reference the class's own `@ApiProperty` schema, so `rpcResourceObjectSchema` merges the declaration into it (`documentPlainResourceFields`) — only into the properties `@ApiProperty` already describes, since adding one would publish whatever type the reflection metadata happens to hold.

**Deliberately excluded.** Request-aware closures (Laravel's `readOnly(fn($request) => …)`): the metadata is read at bootstrap to generate the OpenAPI document, so it cannot depend on a request; dynamic policy belongs in the `beforeCreate` / `beforeUpdate` hooks. Also class-validator **validation groups** as the mechanism: a probe against this toolchain confirmed that validating with `groups` makes `whitelist` strip every property whose decorators carry no matching group _and_ skips their validators — so a consumer's ungrouped `@IsEmail()` would vanish silently. Groups would put the boilerplate on every field instead of on the exceptions, and have no Zod equivalent.

**Later: a `validations` member** on the same decorator, replacing per-property `@IsBoolean()` etc. Decided shape:

- **Vocabulary**: JSON Schema / OpenAPI (`type`, `format`, `minLength`, `pattern`, `enum`, `minimum`, …) rather than an invented one. It is already standardised, already what this package emits for documentation, and maps mechanically onto both Zod and the common subset of class-validator.
- **Imperative adapter, one decorator, chosen at the root.** The adapter reads this metadata and validates values itself; it does not delegate to a validator's own decorator metadata. The reason is concrete: class-validator registers constraints **at decoration time**, so an adapter selected later (at bootstrap) could never register them retroactively — a per-validator import path (`…/class-validator`, `…/zod`) would be the only alternative, and it would tie the declaration to one implementation. The imperative route is what makes the validators genuinely interchangeable behind a single declaration.
- **Escape hatch, mandatory**: cross-field, asynchronous and database-backed rules (uniqueness) do not fit a declarative vocabulary. Native validator decorators must keep working alongside, or consumers are trapped.

That step needs `JsonApiModule.forRoot()` to carry the adapter choice; the module is a static `@Module` today, so the option should be added (keeping the plain import working) before anything depends on it.

## Related resources that do not exist

A document that links to a resource that does not exist answers `404`, and `CrudServiceBase` decides it (`writeLinking`), not an exception filter. PostgreSQL reports the same SQLSTATE, `23503`, for a link to a missing row, for a delete of a row others still reference and for a wrong id the application wrote itself. Only the first is the client's, and a filter cannot tell them apart: it would answer `404` to a bug and keep it from the error reporter.

The service looks up the resources the document names and refuses the ones that are missing. It does so only after a violation, never before the write: a write that succeeds costs no query, and a check made before it could be outdated by the time it runs. It does not match the name of the constraint against TypeORM's metadata either: that names a relationship, not which member of a to-many is missing, and only while the schema keeps the names TypeORM generates.

Some links are never refused, and those are looked up before the write (`ensureLinkableOrThrow`), at the cost of a query for each such relationship the document names:

- **The foreign key is in the row of the related resource**, as in a one-to-many or a one-to-one seen from the side that does not own it. Linking one that does not exist updates no row, which is not an error. The number of rows matched would save the query, but when a resource is created it is `save()` that links its members, and it does not tell that number.
- **The relation cascades inserts.** When a resource is created, TypeORM inserts the missing one too, with the id the client sent.

An outdated check does no harm to the first ones: a member deleted after it ends up as if it had been deleted after the write.

An integer id too large for the key of its resource gets the same `404`, although it fails before any foreign key is checked, as a value out of range. The ids the document names decide it (`isRefusedLink`), not the SQLSTATE: an attribute out of range has the same one, and that failure stays a `500`.

The lookup runs once the write has rolled back. `addToManyRelationship` is a single statement and opens no transaction, so inside one the application opened there is nothing to roll back to, the lookup fails and the violation surfaces as it is. The other writes that link resources open their own, which is a savepoint there. `replaceToManyRelationship` needs it in any case: it removes members before it adds the new ones, and a refusal must leave the relationship as it was.

## Members that are already linked

A `POST` to a to-many relationship succeeds when some of its members, or all, are already there. For a many-to-many, `CrudServiceBase` inserts into the junction table with `ON CONFLICT DO NOTHING` (`linkToManyMembers`) instead of asking first which links exist. A comparison misses the links a concurrent request adds, the ones to soft-deleted resources, which TypeORM leaves out of what it loads, and a uuid spelled in upper case.

An update does compare, because it needs to know what to remove, and adds the rest through the same insert.

## The one injectable seam (`JSON_API_SERVER_ERROR_REPORTER`)

The catch-all filter is the only point that knows both the final status and the structural `EntityNotFoundError → 404` mapping, because Nest runs only the first filter whose `@Catch` matches. That makes it the right place to hand server errors to an application's error tracking — and the wrong place to name a vendor, so the filter takes an `@Optional()` token instead and calls it only on `status >= 500`. With no provider the behaviour is unchanged, which is what keeps the package free of an error-tracking dependency while still offering the seam.

**Worth knowing before adding any other optional dependency**, because it is easy to mistake for a framework bug and is not one. `@Inject` tokens are read with `Reflect.getMetadata`, which walks the prototype chain, while `@Optional()` markers are read with `Reflect.getOwnMetadata`, which does not. A subclass therefore inherits the _requirement_ without the permission to go without it, and refuses to instantiate.

That asymmetry is **deliberate, and new in NestJS 12** ([nestjs/nest#2581](https://github.com/nestjs/nest/issues/2581), and the [v12 migration guide](https://docs.nestjs.com/migration)): v11 inherited the marker and quietly resolved a genuinely missing dependency to `undefined`, which is the failure the change trades away. Re-declaring the constructor in the subclass is the documented remedy, not a workaround — `JsonApiNotFoundExceptionFilter` does exactly that, and so must any consumer subclassing a filter.

The dist canary (`src/dist-smoke/`) is what caught it: the unit tests construct filters directly and never exercise Nest's injector, so they stayed green.

## Naming

Public decorators and providers keep the `JsonApi` prefix (`@JsonApiResource`, `@JsonApiResourceField`, `JsonApiModule`, …) even where the package scope would already disambiguate. The prefix is a discovery affordance: typing `JsonApi` in an editor surfaces the whole family. Length is the accepted trade-off; do not mix prefixed and unprefixed names in the same family.

## TODO: optimistic locking (`@VersionColumn`)

Support for `@VersionColumn` today stops at the `readOnly` treatment above. `CrudServiceBase.update()` does a read-then-write with no concurrency guard, so two overlapping `PATCH`es lose one update silently. Implementing the feature would need, roughly in order:

1. An `src/entity/` helper resolving the version column's property name (`mode: 'version'`).
2. `ETag` emission from the interceptor on single-resource responses when the resource has a version column.
3. `If-Match` handling on `PATCH` / `DELETE` — pass the version through to TypeORM's `save()` so it raises, or compare before writing.
4. A filter mapping TypeORM's `OptimisticLockVersionMismatchError` to `409` (or `412` when it arrives via `If-Match`). It must recognise the error **structurally**, like `isEntityNotFoundError` does — the same duplicated-`typeorm` hazard applies.
5. Matchers / e2e coverage for the conflict path in `@elegantech/json-api-testing`.

Open design decisions, to settle against a real use case rather than up front:

- **Where the version is exposed**: an HTTP `ETag` (idiomatic per RFC 9110; JSON:API 1.1 defines no locking), `data.meta.version` (idiomatic JSON:API), or both.
- **Whether `If-Match` is optional** (permissive: only checked when sent) **or required** on mutations (strict: missing precondition answers `428`).
