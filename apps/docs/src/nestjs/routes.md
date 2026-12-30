# Routes

Each decorator registers a route and documents it in OpenAPI from the entity, and `CrudServiceBase` has the method that serves it. [A controller](#a-controller) shows where they are imported from.

## A resource

The route, its decorator and the method of the service, for a resource `articles`:

```text
GET     /articles            @JsonApiFetchResourceCollection   findAll
GET     /articles/:article   @JsonApiFetchResource             findOne
POST    /articles            @JsonApiCreateResource            create
PATCH   /articles/:article   @JsonApiUpdateResource            update
DELETE  /articles/:article   @JsonApiDeleteResource            remove
POST    /articles/:article   @JsonApiRestoreResource           restore
```

Each decorator takes the entity: `@JsonApiFetchResource(Article)`.

## A to-many relationship

The same three, for the relationship `tags` at `/articles/:article/relationships/tags`:

```text
GET     @JsonApiFetchToManyRelationship     fetchToManyRelationship
PATCH   @JsonApiReplaceToManyRelationship   replaceToManyRelationship
POST    @JsonApiAddToManyRelationship       addToManyRelationship
DELETE  @JsonApiRemoveToManyRelationship    removeToManyRelationship
```

Each decorator takes the entity, the name of the relationship and the related entity: `@JsonApiFetchToManyRelationship(Article, 'tags', Tag)`.

`addToManyRelationship` links the members that are missing and leaves the ones already there as they are, so repeating the request succeeds.

## A fetch with no resource

A `GET` handler that returns `null` answers `200` with `null` as its primary data, as the related resource of an empty to-one relationship does:

```json
{
  "jsonapi": { "version": "1.1" },
  "data": null,
  "links": { "self": "/articles/2/author" }
}
```

- **A resource that does not exist is still a `404`**: `findOne` throws for it. `null` is for a route that exists and has nothing to return.
- **`Prefer: return=minimal` has no effect on a `GET`.** It decides what a write answers.
- **A write whose handler returns nothing still answers `204`.**

## A controller

`@JsonApiController()` marks the controller, and each handler takes its query and its body through the decorators of the package:

```ts
import {
  CrudControllerBase,
} from '@elegantech/json-api-nestjs-typeorm';
import {
  JsonApiBody,
  JsonApiCollectionQueryParams,
  JsonApiController,
  JsonApiCreateResource,
  JsonApiFetchResource,
  JsonApiFetchResourceCollection,
  JsonApiResourceQueryParams,
} from '@elegantech/json-api-nestjs-typeorm/decorators';
import {
  JsonApiQueryParamsDto,
  JsonApiSingleQueryParamsDto,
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

  @JsonApiFetchResource(Article) // [!code highlight]
  findOne(
    @Param('article') id: string,
    @JsonApiResourceQueryParams(Article)
    query: JsonApiSingleQueryParamsDto
  ) {
    return this.service.findOne(id, { queryParams: query });
  }

  @JsonApiCreateResource(Article) // [!code highlight]
  create(@JsonApiBody() body: CreateArticleDto) {
    return this.service.create(body);
  }
}
```

`CreateArticleDto` is a generated document: see [Validation](/nestjs/validation#class-dtos).

## Paths

The path is the resource type, and the parameter its singular: `articles` is served at `/articles/:article`. Two options replace them:

| Option        | What it replaces                                                                            |
| ------------- | ------------------------------------------------------------------------------------------- |
| `pathSegment` | The segment of the resource, as in `users` or `events/:event/markets`.                      |
| `paramName`   | The name of the parameter. `null` registers a route with no id, for an alias such as `/me`. |

## Hooks

`CrudServiceBase` calls `beforeCreate`, `beforeUpdate`, `beforeDelete` and `beforeRestore` before each write. They do nothing until a service overrides them:

```ts
import { CrudServiceBase } from '@elegantech/json-api-nestjs-typeorm';

@Injectable()
export class ArticlesService extends CrudServiceBase<Article> {
  // [!code highlight:5]
  protected override async beforeDelete(
    article: Article
  ): Promise<void> {
    // Throw here to refuse the delete.
  }
}
```

## Deleting and restoring

- **`DELETE` soft-deletes** a resource whose entity has a `@DeleteDateColumn`, and deletes for good any other.
- **`?forceDelete=true`** deletes for good a resource that would be soft-deleted.
- **`filter[withDeleted]=true`** also reaches soft-deleted resources, in a collection and by id.
- **The restore route** brings a soft-deleted resource back. It takes no body.
