# @elegantech/json-api-nestjs-typeorm

[JSON:API 1.1](https://jsonapi.org) server implementation for **NestJS 11/12 + TypeORM** (on `@nestjs/platform-express`, or `@nestjs/platform-node` from Nest 12.3): resource decorators, a serializer interceptor, query-string → TypeORM translation with strict validation, runtime OpenAPI DTO generation, JSON:API error envelopes, and abstract CRUD bases.

Built on [`@elegantech/json-api-core`](../json-api-core) (framework-agnostic types + the filter dialect).

## Install

```sh
pnpm add @elegantech/json-api-nestjs-typeorm @elegantech/json-api-core
```

Peer dependencies (your app provides them): `@nestjs/common` / `@nestjs/core` ^11.0.2 or ^12.0.2, `@nestjs/swagger` ^11.4.4 or ^12, `@nestjs/mapped-types` ^2.1 or ^12, `typeorm` ^1, `class-validator`, `class-transformer`, `rxjs`, `reflect-metadata`. Requires Node.js >= 24.11, as TypeORM does.

**HTTP adapters.** `@nestjs/platform-express`, and `@nestjs/platform-node`, which exists from Nest 12.3 on: the suite runs on both. The package imports neither, so an application installs only the one it uses. The `405` handling reads each adapter's router; on any other adapter, a method a path is not served under answers a plain `404`.

## Quick start

```ts
// app.module.ts — registers the validation pipe, serializer interceptor and
// the five global exception filters.
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

@Module({ imports: [JsonApiModule /* , TypeOrmModule.forRoot(...) */] })
export class AppModule {}
```

```ts
// main.ts — parsers for JSON:API bodies and bracketed query parameters (see "Body and query parsing").
const app = await NestFactory.create<NestExpressApplication>(AppModule);

app.useBodyParser('json', { type: ['application/json', 'application/vnd.api+json'] });

app.set('query parser', 'extended');
```

```ts
// article.entity.ts — NO base class required: any @Entity() class works.
import { JsonApiResource } from '@elegantech/json-api-nestjs-typeorm/decorators';

@Entity()
@JsonApiResource({ resourceType: 'articles' })
export class Article {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @Column('varchar')
  title?: string;

  @ManyToOne(() => Author)
  author?: Author;
}
```

```ts
// articles.service.ts / articles.controller.ts
import { CrudControllerBase, CrudServiceBase } from '@elegantech/json-api-nestjs-typeorm';
import {
  JsonApiCollectionQueryParams,
  JsonApiController,
  JsonApiFetchResource,
  JsonApiFetchResourceCollection,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

@Injectable()
export class ArticlesService extends CrudServiceBase<Article> {
  constructor(@InjectEntityManager() entityManager: EntityManager) {
    super(entityManager, Article);
  }
}

@JsonApiController('articles')
export class ArticlesController extends CrudControllerBase<Article> {
  constructor(service: ArticlesService) {
    super(service);
  }

  @JsonApiFetchResourceCollection(Article)
  findAll(@JsonApiCollectionQueryParams(Article) query: JsonApiQueryParamsDto) {
    return this.service.findAll({ queryParams: query });
  }
}
```

Out of the box per resource: `filter` (every operator of the dialect, relation paths, `or` groups — see [Filtering](#filtering)), `sort`, `page[number]/page[size]`, `include` (dot paths, cycle detection), sparse `fields[type]`, soft-delete via `filter[withDeleted]` + `?forceDelete`, to-many relationship sub-routes, and OpenAPI documentation generated **at runtime** from entity metadata (no `@nestjs/swagger` CLI plugin needed).

Invalid input never reaches the database as a 500: unknown fields/relations → 400, operator/column-type mismatches and malformed UUIDs → 422, a document for another resource → 409, an id in a document that creates a resource → 403, a relationship to a resource that does not exist → 404, an `Accept` that rules out JSON:API → 406, a body not sent as JSON:API → 415 (see [Content negotiation](#content-negotiation)) — always as JSON:API error envelopes.

Eight guards worth knowing about, because they decide a status code you would otherwise get as a 500 — or as a `200` that reads as if the write had been applied in full:

- **A member the write document does not declare answers 422.** `JsonApiValidationPipe` validates with `forbidNonWhitelisted`, so an attribute or relationship outside the generated create/update document is _refused_ — code `whitelistValidation`, the member itself in `source.pointer` — instead of being stripped from the body behind a `200`. Nothing of such a request is applied. The exception is what JSON:API permits and this layer ignores: `meta` and `links` on the document, the resource object and each relationship, plus a top-level `jsonapi`, are tolerated and discarded (declared per object with `allowJsonApiMembers`), so a client can send back a document it just read.
- **A document for another resource answers 409.** The resource object must name its `type`, and an update document its `id` too: leaving either out is a 422 at `/data/type` or `/data/id`. A `type` the endpoint does not serve answers 409 with that error alone, code `MatchesResourceType`, whatever else the document gets wrong. So does an update whose `id` is not the one of the resource it updates, code `json-api/RESOURCE_ID_MISMATCH`: `CrudServiceBase.update` compares it with the id the route resolved, so a route like `/me` is checked against the resource it stands for. The identifiers inside `relationships` still take the type of their relationship when they leave it out, and another type there is still a 422.
- **An id in a document that creates a resource answers 403.** The server assigns ids, and JSON:API answers a client-generated one with 403: the error comes alone, code `json-api/CLIENT_GENERATED_ID` at `/data/id`, unless the `type` is also wrong, which answers 409 first. The create document leaves `id` out of its schema, and `CrudServiceBase.create` refuses one as well, for a body that reaches it another way.
- **A relationship to a resource that does not exist answers 404.** One error for each missing resource, code `json-api/RELATED_RESOURCE_NOT_FOUND`, with `source.pointer` at the `id` that names it (`/data/relationships/author/data/id`), and nothing is written. The create, update and to-many relationship methods of `CrudServiceBase` answer it when PostgreSQL refuses the write over a foreign key, so a relationship whose column has no such constraint is not checked, and neither is a one-to-many, whose foreign key is on the other side. A foreign key that fails while every resource the document names exists is still a 500: the application wrote the wrong id, not the client.
- **What a client may write is declared once, per property.** The create document, the update document and the served resource object are generated separately, and an attribute reaches each one only if it is respectively creatable, updatable or readable. TypeORM supplies the defaults, so most resources annotate nothing: `@CreateDateColumn` / `@UpdateDateColumn` / `@DeleteDateColumn` / `@VersionColumn` are never writable, and a column declared non-updatable is settable on create then immutable. `@JsonApiResourceField()` (from `/decorators`) declares the rest, colocated on the property — `{ hidden: true }` keeps it out of responses while it stays writable (documented `writeOnly`), `{ readOnly: true }` keeps it out of both write documents (documented `readOnly`), `{ readOnly: 'onUpdate' }` accepts it on `POST` and refuses it on `PATCH`, `{ filterable: false }` refuses it in `filter[...]` and `{ sortable: false }` in `sort` — and they combine (`{ hidden: true, readOnly: 'onUpdate' }` is a write-once secret). Every access member only ever restricts, so a declaration can narrow what the ORM allows and never widen it (the same decorator also documents the field — see [Documenting fields](#documenting-fields)). One declaration drives every surface: the three documents, the serializer (a `hidden` attribute is not emitted), the `fields` / `sort` enums and the `filter` documentation, and the query layer itself — filtering or sorting on a field the resource refuses is a **400**, like a field it does not have. Together with the whitelist above, sending a read-only attribute is a **422** naming it, not a value quietly dropped behind a `200`.

  > **`hidden` is not secrecy — read this before relying on it.** The three axes (output, input, query) are independent by design: a field hidden from responses stays filterable and sortable, so `filter[secret][like]=a%` still probes its value and `sort=secret` still leaks its ordering. That is deliberate — a resource may hide a column because what it serves is derived from it (a jsonb locale map whose resolved text ships) while searching inside it is exactly what the column is for. **A genuinely secret field must declare all three: `{ hidden: true, filterable: false, sortable: false }`.** The resource-level `fieldsExclude` means "not serialized" and nothing more, for the same reason.

  > **TypeORM gotcha.** `update: false` lives on `ColumnOptions`, which only the options-object form of `@Column` reaches. Write `@Column({ type: 'uuid', update: false })`; `@Column('uuid', { update: false })` types its second argument as the narrower `ColumnCommonOptions`, which has no `update` — TypeScript rejects the call rather than letting the flag through.

- **A `PATCH` changes only the attributes it carries.** JSON:API reads an attribute missing from an update as unchanged, so the generated update document makes every attribute omittable, even one the entity requires on create — `CrudServiceBase.update` leaves an omitted attribute as it is. An attribute that is sent is validated as on create, and `null` on one that does not take it is still a 422 (see below): omitting an attribute is how to leave it alone, never `null`. The create document is unchanged.
- **`null` on a `NOT NULL` attribute answers 422.** An entity marks an attribute `@IsOptional()` so it can be _omitted_ on create; class-validator reads that as "skip every validator on `null` **or** `undefined`", which used to let an explicit `null` reach the database constraint. The generated create/update DTOs narrow that condition to `undefined` for every attribute backed by a real, non-nullable column: omitting the attribute still works exactly as before, sending `"attr": null` is now a validation error. A `nullable` column keeps accepting `null`, and no entity-side annotation is needed.
- **A relationship the document requires answers 422 when it is missing.** Relationships are optional in a generated write document — a nested route takes the parent from its path — so requiring one is opt-in: `getJsonApiCreateDto(Entity, { requiredRelationships: ['profile'] })`. The pipe then refuses a document that omits it (`/data/relationships/profile`), or that has no `relationships` object at all (`/data/relationships`), and a required to-one must name a resource — `{ "data": null }` is refused at `/data/relationships/profile/data`. The schema marks both as required. A key the document does not declare — misspelled, excluded, or not writable on that operation — throws when the document is built, instead of leaving a requirement nothing enforces.
- **`assertResolvableId(Entity, id)`** (exported from `/utils`) refuses — as a 404 — an id the entity's `uuid` primary key could never hold. `CrudServiceBase` already applies it to the resource's own id on every id-addressed operation; call it yourself when a service takes an id from the route and looks up **another** entity with it (a nested create resolving its parent), so a malformed path id is _not found_ instead of aborting the statement in Postgres.

## Filtering

The first brackets of a `filter` parameter hold the path of a field, with dots between its names, and the second ones an operator:

```text
?filter[status]=active
?filter[age][gte]=18
?filter[author.name][ilike]=jane
?filter[or][0][status]=active&filter[or][1][author.name][ilike]=jane
```

The operators and the rest of the dialect are in [`@elegantech/json-api-core`](../json-api-core#the-filter-dialect-not-part-of-the-jsonapi-spec). A handler does not read those names: `JsonApiModule` and the query-params decorators translate them once, so `query.filter` has `$` operators and nested relations (`{ author: { name: { $ilike: 'jane' } } }`), like a filter a service builds in code. A handler that takes a plain `@Query()` with a class of its own, not one that extends `JsonApiQueryParamsDto`, marks its `filter` with `@IsJsonApiFilter()` (from `/dto`); without it, the filter arrives as the URL spells it.

A name [the specification does not allow](https://jsonapi.org/format/1.1/#query-parameters-custom), or one bracket pair per relation, answers `400` with the right spelling in `detail`. A path takes up to 20 names, and a longer one answers `400` too.

**Moving from the names of earlier versions.** They had a `$` in the URL and nested relations in brackets: `filter[age][$gte]`, `filter[author][name]`, `filter[$or][0][status]`. An application whose clients cannot change all at once accepts both forms, even in one request:

```ts
JsonApiModule.forRoot({ legacyFilterNames: true });
```

- It is off by default, and an application does not conform to JSON:API while it is on. It will be removed in 1.0.
- While it is on, the last brackets are an operator whenever they name one: `filter[author][in]` compares `author`, and a field called `in` is written `filter[author.in]`.
- Errors about a field or its value name the parameter in the new form, even when the client sent the old one, and so does the OpenAPI document.

## Documenting fields

`@JsonApiResourceField` also documents the field: `description`, `example` — or `examples` for several — and `deprecated` reach the OpenAPI schema of every document that declares it, the served resource object as much as the create and update documents. They change nothing at runtime.

```ts
@Column({ type: 'varchar' })
@JsonApiResourceField({ description: 'Headline shown in listings.', example: 'Hello, world' })
title?: string;

@Column({ type: 'varchar' })
@JsonApiResourceField({ examples: ['draft', 'published'] })
status?: string;

@ManyToOne(() => Author)
@JsonApiResourceField({ readOnly: 'onUpdate', description: 'Who wrote it.' })
author?: Relation<Author>;
```

- Declaring both `example` and `examples` throws when the class is defined. A relationship takes `description` and `deprecated` only — its linkage has a fixed shape — so an example on one throws when a document is built.
- **Not `@ApiProperty`.** An `@ApiProperty` on an entity is not read: the generated documents own their schema — type and format come from the column, requiredness and `readOnly` / `writeOnly` from the field access, and all of them differ from one document to the next — so copying the entity's metadata would publish values that contradict them. A plain (non-entity) resource class keeps describing its shape with `@ApiProperty`; the `@JsonApiResourceField` documentation is merged into the properties it describes, and wins.

### From JSDoc (CLI plugin)

With the [`@nestjs/swagger` CLI plugin](https://docs.nestjs.com/openapi/cli-plugin) and its `introspectComments` option, the JSDoc of a property documents it as well: the summary as `description`, `@example` as `example` — several `@example` tags as the `examples` array — and `@deprecated` as `deprecated`.

```ts
/**
 * Headline shown in listings.
 *
 * @example 'Hello, world'
 */
@Column({ type: 'varchar' })
title?: string;
```

```jsonc
// nest-cli.json
{
  "compilerOptions": {
    "plugins": [{ "name": "@nestjs/swagger", "options": { "introspectComments": true } }],
  },
}
```

- **The plugin is required for this, and only for this.** Comments do not exist at runtime, so a build step is the only way to read them; without the plugin everything else works and the JSDoc is simply not used.
- It processes the files matching its `dtoFileNameSuffix` (`.dto.ts` and `.entity.ts` by default), and the summary must land under `description` (`dtoKeyOfComment`, also the default).
- **SWC**: load the plugin metadata with `await SwaggerModule.loadPluginMetadata(metadata)` before `SwaggerModule.createDocument`, as the plugin documentation describes. The documents read the JSDoc when the OpenAPI document is generated, not when they are built, so that order is all they need.
- `@JsonApiResourceField` wins over the JSDoc member by member, and `example` / `examples` count as one member: a declared `example` silences every `@example` tag. Nothing else comes from the plugin — never its `type` or `required`. On a relationship a JSDoc `@example` is ignored rather than refused, since a code comment also serves the people reading the code.

## Scoping collections

A collection is sometimes only meaningful scoped: the records of one profile, the versions of one lineage. The nested route that says so in its path (`GET /profiles/:profile/logs`) often has a flat twin (`GET /logs`) where the same scope travels in the filter — and nothing makes the client send it, so the flat twin silently means "everyone's".

`assertRequiredFilters` (from `/utils`) makes the route demand it, and hands back the value it demanded:

```ts
@JsonApiFetchResourceCollection(Log)
findAll(@JsonApiCollectionQueryParams(Log) query: JsonApiQueryParamsDto) {
  const { 'profile.id': profileId } = assertRequiredFilters(query.filter, ['profile.id']);

  return this.logsService.findAllForProfile(profileId, { queryParams: query });
}
```

Each path must be pinned to one value — a bare value or an `eq`, as in `filter[profile.id]=…`. `in`, ranges and conditions inside an `or` group do not count, since they may match more than one thing. Otherwise the answer is one error per missing path, code `json-api/REQUIRED_FILTER`, with `source.parameter` naming it. The status is `400` by default. Pass `{ status: HttpStatus.FORBIDDEN }` where the filter is what scopes the collection to the caller, because there its absence is not a malformed request but one this caller may not make.

Where the bound does not come from the request at all, the service declares it once. Override `collectionScope()` on `CrudServiceBase`, and every row `findAll` returns must meet that condition:

```ts
@Injectable()
export class StaffService extends CrudServiceBase<User> {
  protected override collectionScope(): FindOptionsWhere<User> {
    return { kind: 'staff' };
  }
}
```

The scope is AND-ed into each branch of the client's `where`, so a `filter[or]` cannot reach past it. A client condition on the same field narrows it instead of being replaced: `filter[kind]=customer` matches nothing rather than every staff row, and a filter on a relation the scope also constrains keeps both conditions. `collectionScope()` bounds the collection only, because an id may address more than the listing shows. `scopeWhere(where, scope)` (from `/query`) is the same merge, for a service that builds its own find options.

Where the bound depends on who is asking — a customer reaches the rows of their own profile, an admin every row — it travels with the call instead. `scope` on `IServiceOperationOptions` is the rows the caller may reach, as a TypeORM `where` (a list is several of which one must hold, one per rule that grants the caller some rows). Every operation that resolves rows applies it — `findAll`, `findOne`, `update`, `remove`, `restore` — so a row outside it reads as absent (`404`) rather than as forbidden, and a listing cannot show what a single read would hide. Build it from the caller's permission rules, never from the client's filter, and leave it `undefined` for a caller who reaches every row:

```ts
@JsonApiFetchResource(Meal)
findOne(
  @CurrentUser() user: User,
  @Param('meal') id: string,
  @JsonApiResourceQueryParams(Meal) query: JsonApiSingleQueryParamsDto
) {
  // `reachableRows` is yours: the `where` your permission rules grant this user on this resource.
  return this.mealsService.findOne(id, { queryParams: query, scope: reachableRows(user, Meal) });
}
```

Three helpers go with it:

- **`andScopes(a, b)`** (from `/query`) ANDs two scopes, or is whichever exists. It is what `findAll` does with `collectionScope()` and the caller's, and what a service does to pin a nested collection to the parent the route resolved — `scope: andScopes(options.scope, { profileId })` — rather than as a key of the client's filter, which answers `400` when the resource declares that field `filterable: false`.
- **`assertReachable(id, { scope })`** on `CrudServiceBase` answers for a parent a route names before its children are read or written under it: the row exists and the caller reaches it, or the `EntityNotFoundError` a fetch would raise — the same `404`, without saying which of the two failed — at the cost of an `EXISTS` instead of a load. `withDeleted: true` reaches a soft-deleted parent.
- **`readSingleFilterValue(filter, path)`** (from `/utils`) is `assertRequiredFilters` taken as an answer rather than a refusal: the pinned value, or `undefined`. For a collection that demands the parent only from a bounded caller and lets an unbounded one list everything.

## Validation

Request bodies and query parameters are validated by `JsonApiValidationPipe`, registered globally by `JsonApiModule`. It takes two kinds of contract and reports both through the same JSON:API error envelope — status `422`, one error per failure (a resource object of a type the endpoint does not serve answers `409` with that error alone, and one that names its id in a document that creates it `403`), the offending member in `source.pointer` (bodies) or `source.parameter` (query and path).

**Class DTOs** are the default, validated with class-validator. This is what the generated create/update documents use.

A generated document is built at runtime, so TypeScript only knows the `type` and `id` of its `data`. Declare the rest as a type argument, picked from the entity, and the handler reads the body typed:

```ts
import { getJsonApiCreateDto } from '@elegantech/json-api-nestjs-typeorm/dto';

interface ICreateArticleDocument {
  data: {
    type: string;
    attributes?: Pick<Article, 'title'> & { publishedAt?: string };
  };
}

export class CreateArticleDto extends getJsonApiCreateDto<ICreateArticleDocument>(Article) {}

@JsonApiCreateResource(Article)
create(@JsonApiBody() body: CreateArticleDto) {
  return this.service.create(body); // body.data.attributes?.title is typed
}
```

`getJsonApiUpdateDto` takes the same argument. It is only a type: the entity and the options still decide what the document accepts. The body reaches the handler as it was sent, so a date column is written as the `string` it is in JSON.

**Standard Schemas** — Zod, Valibot, ArkType, anything implementing [Standard Schema](https://github.com/standard-schema/standard-schema) — are supported on **NestJS 12**, which carries the schema on the parameter metadata:

```ts
import { z } from 'zod';

const createArticle = z.object({
  data: z.object({
    type: z.literal('articles'),
    attributes: z.object({ title: z.string().min(1) }),
  }),
});

@Post()
create(@Body({ schema: createArticle }) body: z.infer<typeof createArticle>) {
  return this.service.create(body);
}
```

An issue path becomes the pointer, so `['data', 'attributes', 'title']` is reported at `/data/attributes/title`, and `meta.value` echoes the member that failed. A Standard Schema issue carries no machine-readable identifier the way a class-validator constraint does, so these errors have no `code`.

Two details worth knowing:

- **The schema's output reaches the handler.** Unlike the class branch, which defaults to `transform: false` because a JSON:API document is checked and not rebuilt, the schema branch returns what the schema produced — coercions, defaults and `.transform()` included. Pass `transform: false` to the pipe to keep the raw request value instead; an explicit setting governs both branches.
- **Raw bodies are marked on the schema.** `@JsonApiRawBody()` marks a DTO _class_ as a flat, non-envelope body so its pointers are rooted at the body itself (`/credentials/password`). Its schema counterpart is `jsonApiRawBodySchema()`, which wraps the declaration in place:

  ```ts
  const credentials = jsonApiRawBodySchema(z.object({ password: z.string().min(1) }));
  ```

Nothing in the schema branch reads `design:*` metadata, so it behaves the same whether the application compiles with `tsc` or SWC, and whether or not it enables the `@nestjs/swagger` CLI plugin.

## Configuring the module

`JsonApiModule` works imported as-is. `JsonApiModule.forRoot()` is the same module with options:

```ts
JsonApiModule.forRoot({
  validation: { errorStatus: HttpStatus.BAD_REQUEST, transform: true },
});
```

Both register exactly the same enhancers — the options travel through a token the module gives a default value and `forRoot` overrides, so there is no second global pipe, interceptor or filter either way.

The module is global and exports that token, so the options also reach the incoming-headers guard that `@JsonApiController` attaches in your own modules. Import it once, at the root: a `@JsonApiController` in an application that does not import it fails at bootstrap, instead of negotiating with defaults nobody chose.

`negotiation` relaxes how those routes read `Accept` — see [Content negotiation](#content-negotiation).

`validation` reaches the global validation pipe, and two of its options are easy to misread:

- **`errorStatus`** is the `status` member the JSON:API error objects carry, **not** the response status. A validation failure always answers HTTP 422, so setting this to anything else makes the document disagree with its own response. A resource object of another type answers 409 and an id in a document that creates a resource 403, and their errors carry that status whatever this is.
- **`transform`** decides whether the handler receives what validation produced — the DTO instance, or the schema's output. It defaults to `true`, so `instanceof` holds and methods on the DTO are callable; set it to `false` for a plain object. It does **not** decide whether values are converted: `@Type(() => Number)` applies either way, so `page[size]=10` arrives as the number `10` even with it off.

Any other `ValidationPipeOptions` pass through on top.

> Values read while classes are being decorated cannot be configured here — the page size baked into the generated OpenAPI parameters, for one. Decoration runs long before any module is instantiated, so such an option would appear to work and silently not.

## Content negotiation

Every route under `@JsonApiController` negotiates strictly:

| Request                                                         | Response                            |
| --------------------------------------------------------------- | ----------------------------------- |
| `Accept` names `application/vnd.api+json`                       | served as JSON:API                  |
| `Accept` without it — missing, empty, `*/*`, `application/json` | `406 Not Acceptable`                |
| a body not sent as `application/vnd.api+json`                   | `415 Unsupported Media Type`        |
| both at once                                                    | `400 Bad Request`, with both errors |

`406` describes what the client can receive, `415` what it sent; when both fail, JSON:API asks for the most generally applicable 4xx.

Two `forRoot()` options relax the `Accept` side, both off by default, for clients that cannot send the JSON:API media type — an API reference UI trying out a request, a generic JSON client:

```ts
JsonApiModule.forRoot({
  negotiation: { noPreferenceAsJsonApi: true, plainJsonAsJsonApi: true },
});
```

- **`noPreferenceAsJsonApi`** serves JSON:API to a request that states no preference: no `Accept`, an empty one, or `*/*`.
- **`plainJsonAsJsonApi`** serves JSON:API to an `Accept` that is exactly `application/json`.

The `Content-Type` side is never relaxed.

**Errors are always a JSON:API errors document**, whichever filter produces them. Only their `Content-Type` follows `Accept`: `application/json` when the client accepts that but not `application/vnd.api+json` — so a client refused with `406` can still read why — and `application/vnd.api+json` otherwise, since RFC 9110 lets a server disregard an `Accept` it cannot satisfy. `resolveErrorMediaType(request)` (from `/utils`) makes that choice, for an application's own filters.

**A route that does not serve JSON:API** — an OpenAPI document, a file — declares what it produces with `@Produces()` (from `/decorators`), on the handler or on the whole controller:

```ts
@Get('openapi.json')
@Produces('application/json')
getOpenApiDocument(): OpenAPIObject {
  return this.document;
}
```

The interceptor then passes its response through untouched, even when the client asks for JSON:API; the incoming-headers guard stands aside, so such a route can live under `@JsonApiController`; and `ProducesGuard` answers `406` when `Accept` does not admit the declared type. A missing `Accept`, or a wildcard that covers the type, is admitted there.

## Body and query parsing

The application sets up both parsers when it bootstraps; this package registers none of its own. How large a body may be, whether `rawBody` is kept, and which routes must read the raw stream themselves (an authentication handler, a proxy) are the application's decisions, and a parser registered from a module could not see them.

**Bodies.** Nest's default JSON parser reads `application/json` only, and a JSON:API document arrives as `application/vnd.api+json`. Register one parser for both:

```ts
app.useBodyParser('json', { type: ['application/json', 'application/vnd.api+json'] });
```

Further body-parser options (`limit`, …) go in the same object, and Nest applies the application's own `rawBody` setting to it.

A JSON:API body that no parser read means a misconfigured application, not a malformed request. The incoming-headers guard fails it as a `500` with no detail for the client, and the error it logs, also handed to the [server error reporter](#reporting-server-errors), names the missing parser. Left to validation, the request would answer `422`, as if the client had sent no document.

**Query parameters.** `filter[...]`, `page[...]` and `fields[...]` need a parser that nests bracketed keys, which neither adapter does by default. On Express, switch to `qs`:

```ts
app.set('query parser', 'extended');
```

A bracketed parameter left flat fails the same way: a `500` whose logged error names it. Otherwise validation would refuse `page[number]` as an unknown parameter (`422`), and a route that validates no query would ignore `fields` without a word.

**On `@nestjs/platform-node`**, the `useBodyParser` call is the same, and the query parser is an option of the adapter, with `qs` installed in the application:

```ts
const app = await NestFactory.create<NestNodeApplication>(
  AppModule,
  new NodeAdapter({ querystringParser: (query) => qs.parse(query) })
);
```

## Error codes

Any `HttpException` reaching the catch-all filter becomes a JSON:API error envelope. If it carries NestJS 12's `errorCode`, it lands on the `code` member — which is what JSON:API defines it for, "an application-specific error code, expressed as a string value":

```ts
throw new BadRequestException('Password is too weak', { errorCode: 'WEAK_PASSWORD' });
```

```json
{
  "errors": [
    { "status": "400", "code": "WEAK_PASSWORD", "title": "BadRequestException", "detail": "Password is too weak" }
  ]
}
```

`code` is omitted when the exception carries none. An exception whose body is already a JSON:API envelope (anything throwing `JsonApiHttpException`) passes through untouched, so it keeps whatever `code` it set.

## Reporting server errors

The catch-all filter logs every `5xx` and can hand it to an error-tracking service of your choice. Provide `JSON_API_SERVER_ERROR_REPORTER` and it is called once per server error, after the log and before the envelope goes out; leave it unprovided and nothing changes.

The log line is the error's stack followed by one `caused by:` block per link of its `cause` chain (`formatErrorChain`, from `/errors`), so an exception that clamps an upstream failure still says which call failed and why. `JsonApiHttpException` takes Nest's `HttpExceptionOptions` as its third argument for exactly that: `new UpstreamUnavailableError(detail, { cause: error })` keeps the original error on the exception, and the response body never carries it. The formatter reads only stacks and messages — never an error's other properties, which is where a database error keeps the statement's parameters and an HTTP client error the request it sent — and the filter logs that text rather than the error object, because a logger's error serializer would copy every enumerable property.

```ts
import { JSON_API_SERVER_ERROR_REPORTER, type IJsonApiServerErrorReporter } from '@elegantech/json-api-nestjs-typeorm';

@Global()
@Module({
  providers: [
    {
      provide: JSON_API_SERVER_ERROR_REPORTER,
      useValue: {
        report: (exception, status, host) => {
          // `host` is untouched: derive the request, the user, whatever your telemetry needs.
        },
      } satisfies IJsonApiServerErrorReporter,
    },
  ],
  exports: [JSON_API_SERVER_ERROR_REPORTER],
})
export class ErrorReportingModule {}
```

Three things worth knowing:

- **`@Global()` is not optional.** Global filters are instantiated inside `JsonApiModule`'s injector, so a provider scoped to a feature module is invisible to them.
- **Only `status >= 500` reaches the reporter.** The 4xx paths — including the structural `EntityNotFoundError → 404` mapping — never do: they are answers, not failures.
- **It is called synchronously** while the response is being formed. Do not block on I/O, and do not throw: a reporter that fails replaces the error the client was about to receive.

The catch-all filter is the right place for this because Nest runs only the first filter whose `@Catch` matches, making it the one point that knows both the final status and that 404 mapping.

## Design notes

- **No inheritance contract**: resources are discovered through TypeORM's metadata storage (`isTypeOrmEntityClass`), never through a mandatory base class. Non-persisted (RPC-style) resource classes still work: their success response is documented as a JSON:API envelope wrapping the class's own `@ApiProperty` schema, with the `@JsonApiResourceField` documentation merged in (declare the `id` property without `@ApiProperty` so it is not duplicated inside `attributes`), and they serialize without relationships.
- **Pagination links keep the request's query.** `first` / `last` / `prev` / `next` are the request URL with only `page[number]` replaced, so filters, `sort` and `page[size]` travel along. A collection whose size is unknown — one served from an upstream that pages without a total — answers with `buildOpenEndedPageMeta(itemCount, itemsPerPage, currentPage, hasNextPage)` (from `/utils`) as its meta instead of `buildMeta`: the document then links `first`, `prev` and `next` (`null` on the last page) and omits `last`.
- Standalone entity introspection lives under `@elegantech/json-api-nestjs-typeorm/entity`.
- Internal layering rules (a future Nest/TypeORM package split is pre-drawn) are documented in [ARCHITECTURE.md](./ARCHITECTURE.md).

## Sub-path exports

`/base`, `/decorators`, `/dto`, `/entity`, `/errors`, `/filters`, `/guards`, `/interceptors`, `/pipes`, `/query`, `/types`, `/utils`, `/validators` — see the JSDoc table in the package root barrel for contents.

## License

Licensed under the [MIT License](./LICENSE).
