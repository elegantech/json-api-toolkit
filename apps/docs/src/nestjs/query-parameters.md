# Query parameters

What a route reads from the query string, with no code per resource. Each parameter is checked against the entity before any query runs.

| Parameter | Example | What it does |
| --- | --- | --- |
| `filter[...]` | `filter[author.name][ilike]=jane` | Every operator of the dialect, relation paths and `or` groups. |
| `sort` | `sort=-createdAt,title` | Orders by one or more fields, descending with `-`. |
| `page[number]`, `page[size]` | `page[number]=2&page[size]=10` | Pages the collection, 25 resources at a time by default. |
| `include` | `include=author.profile` | Adds related resources to `included`, with dot paths and cycle detection. |
| `fields[type]` | `fields[articles]=title` | Sparse fieldsets: only the attributes named. |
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
| filters with an operator the type of the column does not take                             | `422`   |
| filters a `uuid` column with a value that is not a UUID                                   | `422`   |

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
