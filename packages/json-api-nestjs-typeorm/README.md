<div align="center">

# @elegantech/json-api-nestjs-typeorm

**[JSON:API 1.1](https://jsonapi.org) for NestJS and TypeORM.**

Decorate an entity and serve it with filtering, sorting, pagination, compound documents, strict validation and OpenAPI documentation.

[![Documentation](https://img.shields.io/badge/docs-online-blue?logo=vitepress&logoColor=white)](https://elegantech.github.io/json-api-toolkit/nestjs/) [![npm](https://img.shields.io/npm/v/@elegantech/json-api-nestjs-typeorm)](https://www.npmjs.com/package/@elegantech/json-api-nestjs-typeorm) [![CI](https://img.shields.io/github/actions/workflow/status/elegantech/json-api-toolkit/code-review.yml?branch=main&label=CI)](https://github.com/elegantech/json-api-toolkit/actions/workflows/code-review.yml) [![NestJS 11 | 12](https://img.shields.io/badge/NestJS-11%20%7C%2012-e0234e)](https://nestjs.com) [![TypeORM 1.x](https://img.shields.io/badge/TypeORM-1.x-fe0803)](https://typeorm.io) [![Node.js](https://img.shields.io/node/v/@elegantech/json-api-nestjs-typeorm)](https://nodejs.org) [![License: MIT](https://img.shields.io/npm/l/@elegantech/json-api-nestjs-typeorm)](./LICENSE)

</div>

- **Any `@Entity()` is a resource.** One decorator and no base class to extend. The CRUD bases are optional.
- **The query string becomes a TypeORM query.** `filter` with 16 operators, relation paths and `or` groups, plus `sort`, `page`, `include` and sparse `fields`, all checked against the entity.
- **Bad input is a `4xx`, never a `500`.** Nor a `200` that dropped part of a write without a word. The answer is always a JSON:API errors document.
- **Field access declared once.** `@JsonApiResourceField` says what is readable, writable, filterable and sortable, and every layer obeys it.
- **Row-level scoping.** Bound a collection in the service or for each caller, and no filter reaches past it.
- **Your schema library.** Zod, Valibot or ArkType through Standard Schema, on NestJS 12.

## Install

```sh
pnpm add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

It needs Node.js 24.11 or later, NestJS 11 or 12 and TypeORM 1, on `@nestjs/platform-express` or `@nestjs/platform-node`. [The documentation](https://elegantech.github.io/json-api-toolkit/nestjs/#install) has the exact versions.

## Quick start

**1. Import the module.** It registers the validation pipe, the serializer interceptor and the exception filters.

```ts
// app.module.ts
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

@Module({
  imports: [
    JsonApiModule,
    // TypeOrmModule.forRoot(...),
  ],
})
export class AppModule {}
```

**2. Set up the parsers**, for JSON:API bodies and bracketed query parameters.

```ts
// main.ts
const app = await NestFactory.create<NestExpressApplication>(AppModule);

app.useBodyParser('json', {
  type: ['application/json', 'application/vnd.api+json'],
});

app.set('query parser', 'extended');
```

**3. Declare a resource.** Any `@Entity()` class works, with no base class.

```ts
// article.entity.ts
import {
  JsonApiResource,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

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

**4. Add a service.** `CrudServiceBase` has the operations, and the service says which entity they are for.

```ts
// articles.service.ts
import { CrudServiceBase } from '@elegantech/json-api-nestjs-typeorm';

@Injectable()
export class ArticlesService extends CrudServiceBase<Article> {
  constructor(@InjectEntityManager() entityManager: EntityManager) {
    super(entityManager, Article);
  }
}
```

**5. Add a controller.** Each decorator registers a route and documents it.

```ts
// articles.controller.ts
import {
  CrudControllerBase,
} from '@elegantech/json-api-nestjs-typeorm';
import {
  JsonApiCollectionQueryParams,
  JsonApiController,
  JsonApiFetchResourceCollection,
} from '@elegantech/json-api-nestjs-typeorm/decorators';
import {
  JsonApiQueryParamsDto,
} from '@elegantech/json-api-nestjs-typeorm/dto';

@JsonApiController('articles')
export class ArticlesController extends CrudControllerBase<Article> {
  constructor(service: ArticlesService) {
    super(service);
  }

  @JsonApiFetchResourceCollection(Article)
  findAll(
    @JsonApiCollectionQueryParams(Article) query: JsonApiQueryParamsDto
  ) {
    return this.service.findAll({ queryParams: query });
  }
}
```

**The result**, with `Author` declared the same way:

```http
GET /articles?filter[title][ilike]=hello&include=author
Accept: application/vnd.api+json
```

```json
{
  "jsonapi": { "version": "1.1" },
  "data": [
    {
      "type": "articles",
      "id": "6f1c…",
      "attributes": { "title": "Hello, world" },
      "relationships": {
        "author": { "data": { "type": "authors", "id": "b7e2…" } }
      }
    }
  ],
  "links": {
    "self": "/articles?filter[title][ilike]=hello&include=author",
    "first": "/articles?…&page[number]=1",
    "last": "/articles?…&page[number]=1",
    "prev": null,
    "next": null
  },
  "meta": {
    "totalItems": 1,
    "itemCount": 1,
    "itemsPerPage": 25,
    "totalPages": 1,
    "currentPage": 1
  },
  "included": [
    {
      "type": "authors",
      "id": "b7e2…",
      "attributes": { "name": "Jane" }
    }
  ]
}
```

## Documentation

Routes, query parameters, filtering, scoping, validation, errors and configuration are in **[the documentation](https://elegantech.github.io/json-api-toolkit/nestjs/)**.

## License

Licensed under the [MIT License](./LICENSE).
