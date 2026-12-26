# Getting started

A resource served in five steps, with the package [installed](/nestjs/#install).

## 1. Declare a resource

Any `@Entity()` class works, with no base class.

<<< ../../../../examples/platform-express/src/article.entity.ts [article.entity.ts]

`Author` is declared the same way:

<<< ../../../../examples/platform-express/src/author.entity.ts [author.entity.ts]

## 2. Add a service

`CrudServiceBase` has the operations. The service says which entity they are for.

<<< ../../../../examples/platform-express/src/articles.service.ts [articles.service.ts]

## 3. Add a controller

Each decorator registers a route and documents it. [Routes](/nestjs/routes) lists them all.

<<< ../../../../examples/platform-express/src/articles.controller.ts [articles.controller.ts]

## 4. Import the module

It registers the validation pipe, the serializer interceptor and the five global exception filters.

<<< ../../../../examples/platform-express/src/app.module.ts [app.module.ts]

## 5. Set up the parsers

One for JSON:API bodies and one for bracketed query parameters. [Body and query parsing](/nestjs/body-and-query-parsing) explains both, and the setup on `@nestjs/platform-node`.

<<< ../../../../examples/platform-express/src/main.ts [main.ts]

## The result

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
