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

Columns whose value TypeORM maintains — `@CreateDateColumn`, `@UpdateDateColumn`, `@DeleteDateColumn`, `@VersionColumn` — are recognised by their column `mode`: they appear in responses, documented `readOnly`, and are absent from the create and update documents, so sending one is a 422 rather than a value silently dropped. Two questions, deliberately kept apart and answered in different places:

- **May a client write it?** `ORM_MANAGED_COLUMN_MODES` in `resolveJsonApiFieldAccess` (`src/utils/json-api-field-access.ts`). Single source of truth for the whole package, because every surface asks the resolver rather than the column mode. Adding a new managed mode means extending that set and nothing else.
- **How does it document?** `isManagedDateColumnMode` (`src/dto/json-api-dto-factory.ts`). The three timestamps document as `date-time` strings, `version` as an integer. Extend it only when the new mode carries a timestamp.

The factory kept a second copy of the first list until the read/write split removed the need for it — and with it the possibility of a mode being unwritable in one file and writable in the other.

## Documents: create, update, resource object

`src/dto/json-api-dto-factory.ts` builds three documents per resource, each from its own registry and under its own generated schema names (`ArticleCreateAttributesDto`, `ArticleUpdateAttributesDto`, `ArticleAttributesDto`): `getJsonApiCreateDto` (`POST` body), `getJsonApiUpdateDto` (`PATCH` body) and `getJsonApiResourceObjectDto` (the served `data`, no options — the whole entity). The names must differ because Swagger indexes schemas by class name: when the create and the update generated classes shared one, an operation ended up documented with the other's body.

The split is also what makes a write whitelist meaningful — an update declaring `relationships: []` accepts no relationship at all, and the pipe's `whitelist` strips anything absent from the document before `CrudServiceBase` sees it. That is the only place deciding what an update may change; the service applies everything that reaches it.

The three documents differ in **content**, not only in name: `buildAttributesDto` takes the document kind and declares an attribute only where its resolved access allows it — `readable` on the resource object, `creatable` on the create document, `updatable` on the update one (see [Field access model](#field-access-model-jsonapiresourcefield)). Two consequences worth knowing: `rejectNullOnNonNullableColumns` runs on the write documents only, since it narrows a validation condition and nothing validates a response; and the generated schema names must stay distinct, which they already were — the three shapes are now genuinely different, so a collision would document one operation with another's body.

## Field access model (`@JsonApiResourceField`)

Where a resource states, once, what may be read and what may be written. Four pieces: `IJsonApiResourceFieldOptions` / `IJsonApiFieldAccess` (core, `src/resource/`) are the declaration and the resolved shape; `@JsonApiResourceField` (`src/decorators/`) attaches the declaration; `resolveJsonApiFieldAccess` (`src/utils/`) combines it with what TypeORM already knows — this is where the ORM introspection of `src/entity/` meets the Nest-side decorator metadata; and `buildAttributesDto` (`src/dto/json-api-dto-factory.ts`) turns the result into three different documents.

**Declaration.** One property decorator drives every surface, so nothing is repeated across OpenAPI / validation / serialization:

```ts
interface IJsonApiResourceFieldOptions {
  /** Omitted from serialized responses. Still writable unless `readOnly` says otherwise. */
  hidden?: true;
  /** `true` = never writable · `'onUpdate'` = settable on create, immutable afterwards. */
  readOnly?: true | 'onUpdate';
}
```

Two orthogonal axes (output, input), mirroring Laravel JSON:API (`hidden()` ⊥ `readOnly()`/`readOnlyOnUpdate()`) and JsonApiDotNetCore (`AllowView` ⊥ `AllowCreate`/`AllowChange`). Both absent by default; each axis is a union so contradictory values fail at compile time, while legitimate combinations stay expressible (`{ hidden: true, readOnly: 'onUpdate' }` = a write-once secret). OpenAPI's `writeOnly` is **derived** (`hidden` + writable), never declared.

**Inheritance: a redeclaration replaces, it does not merge.** The options are stored on the class, so `Reflect.getMetadata` walks the constructor's prototype chain — it returns the _nearest_ declaration and stops. A subclass restating a property its base already declared therefore drops the base's options wholesale: a base `{ readOnly: true }` under a subclass `{ hidden: true }` resolves to hidden-but-writable. That is the decided behaviour, for three reasons. It is how configuration decorators behave elsewhere (TypeORM's `@Column`, JsonApiDotNetCore's `[Attr]`). It keeps the reasoning local — what a subclass declares is what that subclass means, without chasing ancestors. And it is safe, because it can only loosen the _declaration_: ORM auto-detection is applied in a separate pass by `resolveJsonApiFieldAccess` and is never lost, so a redeclaration can never contradict TypeORM. The escape hatch is one line: a subclass that wants the parent's restriction too states both members — `{ hidden: true, readOnly: true }` — which reads completely at the point of declaration.

**Per-document selection.** `buildAttributesDto` receives the document kind and asks `resolveJsonApiFieldAccess` per candidate attribute, declaring it only where the matching permission holds: `readable` on the served resource object, `creatable` on the `POST` document, `updatable` on the `PATCH` one. One rule is applied by the factory rather than the resolver — an attribute with **no column metadata** is not writable, because it has nothing to write to. The resolver cannot apply it: it is handed a bare property name, and on an entity a property without a column is just as likely to be a relation, which _is_ writable through the relationships object. The factory can, because its candidate list is already attributes-only. It is skipped on plain (non-entity) resource classes, where no property has a column and the decorator is the only source of access.

**Derived OpenAPI flags.** Neither flag is ever declared — both fall out of the resolved access. On the resource object, an attribute no write document accepts documents as `readOnly`. On a write document, an attribute that is never served documents as `writeOnly`.

**The 422.** `JsonApiValidationPipe` runs with `forbidNonWhitelisted: true`, so a member the write document does not declare answers **422** — code `whitelistValidation`, the offending member itself in `source.pointer` — instead of being stripped from the body behind a `200` that reads as saved. Selecting attributes per document is what finally puts managed and immutable attributes on that path: sending `version` or a `readOnly: 'onUpdate'` reference in a `PATCH` is now refused, consistent with the query layer, which already answers 400/422 instead of degrading silently. What the spec permits and this layer ignores (`meta` and `links` on the document, the resource object and each relationship, plus a top-level `jsonapi`) stays tolerated per object through `allowJsonApiMembers` (`src/dto/json-api.common.ts`), so a client can send back a document it just read.

**Still TODO.** Two surfaces do not consult the resolver yet, and both are about output, so they honour the resource-level `fieldsExclude` but not the per-property `hidden`:

1. **Serialization.** `JsonApiInterceptor` deletes the `fieldsExclude` keys from the serialized attributes (`src/interceptors/json-api.interceptor.ts`); a `hidden` property is still emitted. Until this lands, `hidden` is an OpenAPI statement on the response schema, not a runtime one.
2. **Query enums.** `buildJsonApiQueryParamsDecorators` (`src/decorators/json-api-query-params.helper.ts`) drops the `fieldsExclude` columns from the sparse-fieldset enum only — they stay valid sort fields, and the query layer accepts filtering on them. A `hidden` property is dropped from nothing at all, so it is offered, sortable and filterable: its existence leaks, and a `filter` narrows down its value.

Both read `metadata.fieldsExclude` where they should ask `resolveJsonApiFieldAccess(entity, property).readable`, which subsumes it — that substitution is the next step. It also needs a decision the resource-level list never forced: whether an unreadable field stays **sortable and filterable** (it is only the projection that hides it) or is refused there too.

**Auto-detection, and the rule when it conflicts.** ORM-managed column modes (`createDate`, `updateDate`, `deleteDate`, `version`) and `@Column({ update: false })` set the default, so consumers annotate only what the ORM cannot know; plain (non-entity) resources have no metadata, so the decorator is their only source. Where an explicit declaration and TypeORM's own metadata meet:

> The API contract may **narrow** what the ORM allows, never **widen** it.

The rule stands, and the chosen API shape makes it hold by construction: the declaration carries only restrictions, every default is permissive, and the sources combine restrictively — so "more permissive than the ORM" is not expressible and `resolveJsonApiFieldAccess` needs no widening check. Narrowing stays legitimate and silent (a normal column exposed as `readOnly` — the app writes it, clients do not). The bootstrap error this paragraph once called for is therefore unnecessary, but the reason it was wanted is exactly why the shape was chosen: were widening expressible, TypeORM would omit the column from the `UPDATE` and the API would answer `200` without persisting anything — a silent lie.

**Deliberately excluded.** Request-aware closures (Laravel's `readOnly(fn($request) => …)`): the metadata is read at bootstrap to generate the OpenAPI document, so it cannot depend on a request; dynamic policy belongs in the `beforeCreate` / `beforeUpdate` hooks. Also class-validator **validation groups** as the mechanism: a probe against this toolchain confirmed that validating with `groups` makes `whitelist` strip every property whose decorators carry no matching group _and_ skips their validators — so a consumer's ungrouped `@IsEmail()` would vanish silently. Groups would put the boilerplate on every field instead of on the exceptions, and have no Zod equivalent.

**Later: a `validations` member** on the same decorator, replacing per-property `@IsBoolean()` etc. Decided shape:

- **Vocabulary**: JSON Schema / OpenAPI (`type`, `format`, `minLength`, `pattern`, `enum`, `minimum`, …) rather than an invented one. It is already standardised, already what this package emits for documentation, and maps mechanically onto both Zod and the common subset of class-validator.
- **Imperative adapter, one decorator, chosen at the root.** The adapter reads this metadata and validates values itself; it does not delegate to a validator's own decorator metadata. The reason is concrete: class-validator registers constraints **at decoration time**, so an adapter selected later (at bootstrap) could never register them retroactively — a per-validator import path (`…/class-validator`, `…/zod`) would be the only alternative, and it would tie the declaration to one implementation. The imperative route is what makes the validators genuinely interchangeable behind a single declaration.
- **Escape hatch, mandatory**: cross-field, asynchronous and database-backed rules (uniqueness) do not fit a declarative vocabulary. Native validator decorators must keep working alongside, or consumers are trapped.

That step needs `JsonApiModule.forRoot()` to carry the adapter choice; the module is a static `@Module` today, so the option should be added (keeping the plain import working) before anything depends on it.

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
