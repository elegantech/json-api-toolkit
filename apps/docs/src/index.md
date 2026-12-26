---
layout: home

hero:
  name: Elegant JSON:API Toolkit
  text: JSON:API 1.1 for TypeScript
  tagline: An implementation for NestJS and TypeORM, the tools to test any JSON:API service, and the framework-agnostic core under both.
  actions:
    - theme: brand
      text: Get started
      link: /nestjs/getting-started
    - theme: alt
      text: What is it?
      link: /guide/what-is-the-toolkit
    - theme: alt
      text: GitHub
      link: https://github.com/elegantech/json-api-toolkit

features:
  - title: Any entity is a resource
    details: One decorator on a TypeORM entity and no base class to extend. The CRUD bases save code, and nothing requires them.
    link: /nestjs/resources
  - title: The query string becomes a query
    details: Filters with 16 operators, relation paths and or groups, plus sort, page, include and sparse fields, all checked against the entity.
    link: /nestjs/query-parameters
  - title: Strict by default
    details: Invalid input answers a 4xx errors document. Never a 500, and never a 200 that dropped part of a write.
    link: /nestjs/errors
  - title: One declaration per fact
    details: What a field allows is declared once, and the documents, the serializer, the query layer and OpenAPI all read it.
    link: /nestjs/field-access
  - title: Row-level scoping
    details: Bound a collection in the service or for each caller, and no filter reaches past it.
    link: /nestjs/scoping-collections
  - title: Tested against the specification
    details: Validators, matchers and assertions for any JSON:API service, whatever serves it.
    link: /testing/
---

## At a glance

**Declare** a resource on a TypeORM entity, with no base class to extend:

```ts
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

**Query** it with filters, related resources, sorting and pagination:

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

**Test** it against the specification:

```ts
const response = await agent.get('/articles', {
  query: { filter: { title: { $ilike: 'hello' } }, include: 'author' },
});

expect(response.body).toBeJsonApiDocument();
expect(response.body).toHaveJsonApiPaginationMeta({ totalItems: 1 });
```

[What is the toolkit?](/guide/what-is-the-toolkit) has the packages, what they give and what they run on.
