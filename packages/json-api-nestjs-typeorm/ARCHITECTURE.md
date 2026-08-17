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

`src/decorators/`, `src/dto/`, `src/interceptors/`, `src/filters/`, `src/pipes/`, `src/guards/`, `src/validators/`, and `src/json-api.module.ts` depend freely on `@nestjs/common`, `@nestjs/core`, `@nestjs/swagger`, and Express types. This layer stays in this package under any split scenario.

## No consumer inheritance contract

Consumers do not extend any base entity class: any `@Entity()` class decorated with `@JsonApiResource` works. The discriminator between TypeORM entities and plain resource classes is `isTypeOrmEntityClass` (`src/entity/`), a query against TypeORM's metadata-args storage — not duck-typing on inherited statics.

## ORM-managed columns

Columns whose value TypeORM maintains — `@CreateDateColumn`, `@UpdateDateColumn`, `@DeleteDateColumn`, `@VersionColumn` — are recognised by their column `mode` in `src/dto/json-api-dto-factory.ts` and documented `readOnly`, so they appear in responses but never as writable members of the create/update documents. Two predicates, deliberately distinct: `isManagedDateColumnMode` (the timestamps — they document as `date-time` strings) and `isOrmManagedColumnMode` (the timestamps plus `version`, an integer). Adding a new managed mode means extending the second, and the first only if the value is a timestamp.

## Documents: create, update, resource object

`src/dto/json-api-dto-factory.ts` builds three documents per resource, each from its own registry and under its own generated schema names (`ArticleCreateAttributesDto`, `ArticleUpdateAttributesDto`, `ArticleAttributesDto`): `getJsonApiCreateDto` (`POST` body), `getJsonApiUpdateDto` (`PATCH` body) and `getJsonApiResourceObjectDto` (the served `data`, no options — the whole entity). The names must differ because Swagger indexes schemas by class name: when the create and the update generated classes shared one, an operation ended up documented with the other's body.

The split is also what makes a write whitelist meaningful — an update declaring `relationships: []` accepts no relationship at all, and the pipe's `whitelist` strips anything absent from the document before `CrudServiceBase` sees it. That is the only place deciding what an update may change; the service applies everything that reaches it.

## TODO: field access model (`@JsonApiResourceField`)

Agreed design, not yet implemented. Today one `buildAttributesDto` serves both the read and the write documents, `readOnly` is OpenAPI documentation with no runtime effect, and `fieldsExclude` (resource level) only affects serialization and query enums — never the DTOs. The gap: managed columns are writable in practice, and write-only fields cannot be expressed per property.

> **Moves with the read/write split.** `rejectNullOnNonNullableColumns` (`src/dto/json-api-dto-factory.ts`) narrows each `@IsOptional()` condition to `undefined` on every generated `AttributesDto`, the resource object's included. It is a _write_ rule: once the attribute builder itself distinguishes reads from writes it belongs on the writable documents only — on the read one it is inert, since nothing validates a response.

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

**Derived surfaces.** `readOnly` → excluded from the create/update DTOs and documented `readOnly`; `hidden` → deleted from the serialized attributes and dropped from the filter/sort/sparse-fieldset enums.

**What already refuses, and what is left for this step.** `JsonApiValidationPipe` runs with `forbidNonWhitelisted: true`, so a member the write document does **not** declare _already_ answers **422** — code `whitelistValidation`, the offending member itself in `source.pointer` — instead of being stripped from the body behind a `200` that reads as saved. What the spec permits and this layer ignores (`meta` and `links` on the document, the resource object and each relationship, plus a top-level `jsonapi`) is tolerated per object through `allowJsonApiMembers` (`src/dto/json-api.common.ts`), so a client can send back a document it just read. What remains TODO is the **declared but read-only** case: a managed or immutable attribute is still generated onto the `AttributesDto` and still carries `Allow()`, so it is whitelisted and accepted today. Refusing it — while keeping it readable — is what the field access model adds, as the same 422, consistent with the query layer, which already answers 400/422 instead of degrading silently.

**Auto-detection, and the rule when it conflicts.** ORM-managed column modes (`createDate`, `updateDate`, `deleteDate`, `version`) and `@Column({ update: false })` set the default, so consumers annotate only what the ORM cannot know; plain (non-entity) resources have no metadata, so the decorator is their only source. When an explicit declaration disagrees with TypeORM:

> The API contract may **narrow** what the ORM allows, never **widen** it.

Narrowing is legitimate and silent (a normal column exposed as `readOnly` — the app writes it, clients do not). Widening is a bootstrap error naming the fix, because TypeORM would omit the column from the `UPDATE` and the API would answer `200` without persisting anything — a silent lie.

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
