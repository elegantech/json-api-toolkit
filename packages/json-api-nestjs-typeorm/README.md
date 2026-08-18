# @elegantech/json-api-nestjs-typeorm

[JSON:API 1.1](https://jsonapi.org) server implementation for **NestJS 11 + TypeORM** (Express platform): resource decorators, a serializer interceptor, query-string → TypeORM translation with strict validation, runtime OpenAPI DTO generation, JSON:API error envelopes, and abstract CRUD bases.

Built on [`@elegantech/json-api-core`](../json-api-core) (framework-agnostic types + the `$` filter dialect).

## Install

```sh
pnpm add @elegantech/json-api-nestjs-typeorm @elegantech/json-api-core
```

Peer dependencies (your app provides them): `@nestjs/common` / `@nestjs/core` ^11, `@nestjs/swagger` ^11.4, `@nestjs/mapped-types`, `typeorm` ^1, `class-validator`, `class-transformer`, `rxjs`, `reflect-metadata`, `express` ^5. Requires Node.js >= 24. **Express only** — the guard, filters and interceptor use Express request/response types.

## Quick start

```ts
// app.module.ts — registers the validation pipe, serializer interceptor and
// the five global exception filters.
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

@Module({ imports: [JsonApiModule /* , TypeOrmModule.forRoot(...) */] })
export class AppModule {}
```

```ts
// article.entity.ts — NO base class required: any @Entity() class works.
import { JsonApiResource } from '@elegantech/json-api-nestjs-typeorm/decorators';

@Entity()
@JsonApiResource({ resourceType: 'articles' })
export class Article {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('varchar')
  title!: string;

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

Out of the box per resource: `filter` (full `$` operator dialect, nested relations, `$or` groups), `sort`, `page[number]/page[size]`, `include` (dot paths, cycle detection), sparse `fields[type]`, soft-delete via `filter[withDeleted]` + `?forceDelete`, to-many relationship sub-routes, and OpenAPI documentation generated **at runtime** from entity metadata (no `@nestjs/swagger` CLI plugin needed).

Invalid input never reaches the database as a 500: unknown fields/relations → 400, operator/column-type mismatches and malformed UUIDs → 422, wrong media type → 415 — always as JSON:API error envelopes.

Four guards worth knowing about, because they decide a status code you would otherwise get as a 500 — or as a `200` that reads as if the write had been applied in full:

- **A member the write document does not declare answers 422.** `JsonApiValidationPipe` validates with `forbidNonWhitelisted`, so an attribute or relationship outside the generated create/update document is _refused_ — code `whitelistValidation`, the member itself in `source.pointer` — instead of being stripped from the body behind a `200`. Nothing of such a request is applied. The exception is what JSON:API permits and this layer ignores: `meta` and `links` on the document, the resource object and each relationship, plus a top-level `jsonapi`, are tolerated and discarded (declared per object with `allowJsonApiMembers`), so a client can send back a document it just read.
- **What a client may write is declared once, per property.** The create document, the update document and the served resource object are generated separately, and an attribute reaches each one only if it is respectively creatable, updatable or readable. TypeORM supplies the defaults, so most resources annotate nothing: `@CreateDateColumn` / `@UpdateDateColumn` / `@DeleteDateColumn` / `@VersionColumn` are never writable, and a column declared non-updatable is settable on create then immutable. `@JsonApiResourceField()` (from `/decorators`) declares the rest, colocated on the property — `{ hidden: true }` keeps it out of responses while it stays writable (documented `writeOnly`), `{ readOnly: true }` keeps it out of both write documents (documented `readOnly`), `{ readOnly: 'onUpdate' }` accepts it on `POST` and refuses it on `PATCH`, and the two combine (`{ hidden: true, readOnly: 'onUpdate' }` is a write-once secret). Both members only ever restrict, so a declaration can narrow what the ORM allows and never widen it. Together with the whitelist above, sending a read-only attribute is a **422** naming it, not a value quietly dropped behind a `200`. Still open: `hidden` governs the documents, not yet the serializer or the query enums — use the resource-level `fieldsExclude` for those until it does.

  > **TypeORM gotcha.** `update: false` lives on `ColumnOptions`, which only the options-object form of `@Column` reaches. Write `@Column({ type: 'uuid', update: false })`; `@Column('uuid', { update: false })` types its second argument as the narrower `ColumnCommonOptions`, which has no `update` — TypeScript rejects the call rather than letting the flag through.

- **`null` on a `NOT NULL` attribute answers 422.** An entity marks an attribute `@IsOptional()` so it can be _omitted_ from a `PATCH`; class-validator reads that as "skip every validator on `null` **or** `undefined`", which used to let an explicit `null` reach the database constraint. The generated create/update DTOs narrow that condition to `undefined` for every attribute backed by a real, non-nullable column: omitting the attribute still works exactly as before, sending `"attr": null` is now a validation error. A `nullable` column keeps accepting `null`, and no entity-side annotation is needed.
- **`assertResolvableId(Entity, id)`** (exported from `/utils`) refuses — as a 404 — an id the entity's `uuid` primary key could never hold. `CrudServiceBase` already applies it to the resource's own id on every id-addressed operation; call it yourself when a service takes an id from the route and looks up **another** entity with it (a nested create resolving its parent), so a malformed path id is _not found_ instead of aborting the statement in Postgres.

## Design notes

- **No inheritance contract**: resources are discovered through TypeORM's metadata storage (`isTypeOrmEntityClass`), never through a mandatory base class. Non-persisted (RPC-style) resource classes still work: their success response is documented as a JSON:API envelope wrapping the class's own `@ApiProperty` schema (declare the `id` property without `@ApiProperty` so it is not duplicated inside `attributes`), and they serialize without relationships.
- Standalone entity introspection lives under `@elegantech/json-api-nestjs-typeorm/entity`.
- Internal layering rules (a future Nest/TypeORM package split is pre-drawn) are documented in [ARCHITECTURE.md](./ARCHITECTURE.md).

## Sub-path exports

`/base`, `/decorators`, `/dto`, `/entity`, `/errors`, `/filters`, `/guards`, `/interceptors`, `/pipes`, `/query`, `/types`, `/utils`, `/validators` — see the JSDoc table in the package root barrel for contents.
