# Query parameters

What a route reads from the query string, with no code per resource. Each parameter is checked against the entity before any query runs.

| Parameter | Example | What it does |
| --- | --- | --- |
| `filter[...]` | `filter[author.name][ilike]=jane` | Every operator of the dialect, relation paths and `or` groups. |
| `sort` | `sort=-createdAt,title` | Orders by one or more fields, descending with `-`. |
| `page[number]`, `page[size]` | `page[number]=2&page[size]=10` | Pages the collection, 25 resources at a time by default. |
| `include` | `include=author.profile` | [Adds related resources](#including-related-resources) to `included`, with dot paths of up to three relationships. |
| `fields[type]` | `fields[articles]=title,author` | [Sparse fieldsets](#sparse-fieldsets): only the attributes and relationships named. |
| `filter[withDeleted]` | `filter[withDeleted]=true` | Also reaches soft-deleted resources. |
| `forceDelete` | `DELETE /articles/1?forceDelete=true` | Deletes for good a resource that would be soft-deleted. |

A route for one resource reads `include`, `fields` and `filter`. [Filtering](/nestjs/filtering) has the detail of `filter`.

## In a handler

`@JsonApiCollectionQueryParams(Entity)` validates and transforms the query of a collection, so `fields` arrives as arrays and `page` as numbers. `@JsonApiResourceQueryParams(Entity)` does the same for one resource. The route decorator documents the parameters in OpenAPI, and the service takes the result as it is:

```ts
import {
  JsonApiCollectionQueryParams,
  JsonApiFetchResourceCollection,
} from '@elegantech/json-api-nestjs-typeorm/decorators';
import {
  JsonApiQueryParamsDto,
} from '@elegantech/json-api-nestjs-typeorm/dto';

@JsonApiFetchResourceCollection(Article)
// [!code highlight:5]
findAll(
  @JsonApiCollectionQueryParams(Article) query: JsonApiQueryParamsDto
) {
  return this.service.findAll({ queryParams: query });
}
```

## What is refused

| The query…                                                                                | Answers |
| ----------------------------------------------------------------------------------------- | ------- |
| names a field or a relation the resource does not have                                    | `400`   |
| filters or sorts by a field the resource [does not let clients use](/nestjs/field-access) | `400`   |
| includes a path of more than three relationships, such as `a.b.c.d`                       | `400`   |
| has a parameter the route does not read                                                   | `400`   |
| filters with an operator the type of the column does not take                             | `422`   |
| filters with a [value the column cannot hold](/nestjs/filtering#values-that-are-refused)  | `422`   |

A parameter the route does not read is one it does not know, or one of JSON:API that is out of place there: `sort` for one resource, `include` for a relationship. The error names it in `source.parameter`, with the code `json-api/UNSUPPORTED_QUERY_PARAMETER`.

- **A route reads what its handler declares.** With `@JsonApiCollectionQueryParams()`, `@JsonApiResourceQueryParams()` or a `@Query()` of its own class, the class says which parameters there are.
- **A handler that declares no query reads none**, so its route answers `400` to any parameter. One that declares `@Query('name')` reads the ones it names.
- **A parameter the route reads, with a value that is wrong, is still a `422`**: `page[size]=abc`.

## Pagination

A collection answers with the meta of its page and the links to the others:

```json
{
  "links": {
    "self": "/articles?sort=-title&page[size]=10&page[number]=2",
    "first": "/articles?sort=-title&page[size]=10&page[number]=1",
    "last": "/articles?sort=-title&page[size]=10&page[number]=5",
    "prev": "/articles?sort=-title&page[size]=10&page[number]=1",
    "next": "/articles?sort=-title&page[size]=10&page[number]=3"
  },
  "meta": {
    "totalItems": 42,
    "itemCount": 10,
    "itemsPerPage": 10,
    "totalPages": 5,
    "currentPage": 2
  }
}
```

- **The links keep the query of the request.** They are the request URL with `page[number]` alone replaced, so filters, `sort` and `page[size]` travel along.
- **`prev` and `next` are `null`** on the first and on the last page.

### A collection of unknown size

A collection served from an upstream that pages without a total cannot say how many pages there are. It answers with `buildOpenEndedPageMeta()` as its meta, where the others use `buildMeta()`:

```ts
import {
  buildOpenEndedPageMeta,
} from '@elegantech/json-api-nestjs-typeorm/utils';

const meta = buildOpenEndedPageMeta(
  itemCount,
  itemsPerPage,
  currentPage,
  hasNextPage
);
```

The document then links `first`, `prev` and `next` (`null` on the last page) and leaves `last` out.

## Including related resources

`include` names the relationships whose resources come along in `included`:

```http
GET /articles/1?include=author,comments.author
```

- **`included` holds what the paths name, and nothing else.** A relation the server loads on its own, such as an eager one, still shows among the `relationships`, and its resource is included only when a path asks for it.
- **A request that sends `include` always gets the member**, as an empty array when the relationships are empty or the parameter is: `include=`.
- **A request without `include` gets what the server loads by default**: the eager relations, and whatever the service loaded.
- **A path may return to a type it has been through**: `author.articles`, or the `parent` of a category.
- **A to-one relationship that was loaded and is empty links to `null`**, so a client tells it from one that was not asked for.

## Sparse fieldsets

`fields[type]` names what a resource of that type carries. A field is [an attribute or a relationship](https://jsonapi.org/format/1.1/#document-resource-object-fields), so a relationship is named like any attribute:

```http
GET /articles/1?include=author&fields[articles]=title,author
```

```json
{
  "data": {
    "type": "articles",
    "id": "1",
    "attributes": { "title": "Ulysses" },
    "relationships": {
      "author": { "data": { "type": "people", "id": "9" } }
    }
  },
  "included": [
    { "type": "people", "id": "9", "attributes": { "name": "Ana" } }
  ]
}
```

- **A fieldset applies to every resource of its type**, in `data` and in `included`. A type with no fieldset is served whole.
- **A relationship the fieldset does not name is left out**, even when `include` asks for its resource. `include=author&fields[articles]=title` answers the author in `included`, and nothing in the article that links to it: the specification [makes that exception](https://jsonapi.org/format/1.1/#document-compound-documents) to full linkage.
- **An empty fieldset leaves the `type` and the `id` alone**: `fields[articles]=`.

### Moving from earlier versions

Earlier versions applied a fieldset to the attributes alone, and served every relationship. A client that reads a relationship now adds its name to the fieldset of that type:

```http
GET /articles?include=author&fields[articles]=title,author
```

- **Only the fieldset changes.** `fields[articles]=title` becomes `fields[articles]=title,author`, and the `include` stays as it is: it adds the resource to `included`, not the relationship to the article.
- **A type with no fieldset needs no change**: it is served whole.

An application with clients already released, which cannot change, keeps serving every relationship in the meantime:

```ts
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

JsonApiModule.forRoot({ legacySparseFieldsets: true });
```

- **It is off by default**, and an application does not conform to JSON:API while it is on. It will be removed in 1.0.
- **A client that names the relationships it reads is served them either way**, so the clients can change one at a time.
