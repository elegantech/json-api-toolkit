# Getting started

A resource served in five steps, with the package [installed](/nestjs/#install).

## 1. Import the module

It registers the validation pipe, the serializer interceptor and the five global exception filters.

```ts [app.module.ts]
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

@Module({
  imports: [
    JsonApiModule, // [!code highlight]
    // TypeOrmModule.forRoot(...),
  ],
})
export class AppModule {}
```

## 2. Set up the parsers

One for JSON:API bodies and one for bracketed query parameters. [Body and query parsing](/nestjs/body-and-query-parsing) explains both, and the setup on `@nestjs/platform-node`.

```ts [main.ts]
const app = await NestFactory.create<NestExpressApplication>(AppModule);

app.useBodyParser('json', {
  type: ['application/json', 'application/vnd.api+json'],
});

app.set('query parser', 'extended');
```

## 3. Declare a resource

Any `@Entity()` class works, with no base class.

```ts [article.entity.ts]
import {
  JsonApiResource,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

@Entity()
@JsonApiResource({ resourceType: 'articles' }) // [!code highlight]
export class Article {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @Column('varchar')
  title?: string;

  @ManyToOne(() => Author)
  author?: Author;
}
```

## 4. Add a service

`CrudServiceBase` has the operations. The service says which entity they are for.

```ts [articles.service.ts]
import { CrudServiceBase } from '@elegantech/json-api-nestjs-typeorm';

@Injectable()
export class ArticlesService extends CrudServiceBase<Article> { // [!code highlight]
  constructor(@InjectEntityManager() entityManager: EntityManager) {
    super(entityManager, Article);
  }
}
```

## 5. Add a controller

Each decorator registers a route and documents it. [Routes](/nestjs/routes) lists them all.

```ts [articles.controller.ts]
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

@JsonApiController('articles') // [!code highlight]
export class ArticlesController extends CrudControllerBase<Article> {
  constructor(service: ArticlesService) {
    super(service);
  }

  @JsonApiFetchResourceCollection(Article) // [!code highlight]
  findAll(
    @JsonApiCollectionQueryParams(Article) query: JsonApiQueryParamsDto
  ) {
    return this.service.findAll({ queryParams: query });
  }
}
```

## The result

With `Author` declared the same way:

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

## Where to go next

- [Routes](/nestjs/routes): the decorator and the service method of each operation.
- [Query parameters](/nestjs/query-parameters): what a client can ask for with no code per resource.
- [Errors at a glance](/nestjs/errors): the status each kind of invalid request answers.
- [Field access](/nestjs/field-access): what clients may read, write, filter and sort.
