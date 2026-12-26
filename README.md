<div align="center">

# Elegant JSON:API Toolkit

**[JSON:API 1.1](https://jsonapi.org) for TypeScript.**

An implementation for NestJS and TypeORM, the tools to test any JSON:API service, and the framework-agnostic core under both.

[![Documentation](https://img.shields.io/badge/docs-online-blue?logo=vitepress&logoColor=white)](https://elegantech.github.io/json-api-toolkit/) [![CI](https://img.shields.io/github/actions/workflow/status/elegantech/json-api-toolkit/code-review.yml?branch=main&label=CI)](https://github.com/elegantech/json-api-toolkit/actions/workflows/code-review.yml) [![JSON:API 1.1 conformance](https://img.shields.io/github/milestones/progress-percent/elegantech/json-api-toolkit/1?label=JSON%3AAPI%201.1%20conformance)](https://github.com/elegantech/json-api-toolkit/milestone/1) [![Conventional Commits](https://img.shields.io/badge/Conventional%20Commits-1.0.0-%23FE5196?logo=conventionalcommits&logoColor=white)](https://conventionalcommits.org) [![Node.js](https://img.shields.io/badge/node-%3E%3D24-brightgreen)](https://nodejs.org) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

</div>

## Packages

| Package | Version | What it is |
| --- | --- | --- |
| [`@elegantech/json-api-nestjs-typeorm`](./packages/json-api-nestjs-typeorm#readme) | [![npm](https://img.shields.io/npm/v/@elegantech/json-api-nestjs-typeorm?label=)](https://www.npmjs.com/package/@elegantech/json-api-nestjs-typeorm) | JSON:API for NestJS 11/12 and TypeORM: resources from entities, query translation, strict validation, OpenAPI. |
| [`@elegantech/json-api-testing`](./packages/json-api-testing#readme) | [![npm](https://img.shields.io/npm/v/@elegantech/json-api-testing?label=)](https://www.npmjs.com/package/@elegantech/json-api-testing) | Spec validators, `expect` matchers, a typed query builder and a supertest agent. |
| [`@elegantech/json-api-core`](./packages/json-api-core#readme) | [![npm](https://img.shields.io/npm/v/@elegantech/json-api-core?label=)](https://www.npmjs.com/package/@elegantech/json-api-core) | Types, constants and utilities, plus the filter dialect. |

## At a glance

**Declare** a resource on a TypeORM entity, with no base class to extend:

```ts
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
  query: {
    filter: { title: { $ilike: 'hello' } },
    include: 'author',
  },
});

expect(response.body).toBeJsonApiDocument();
expect(response.body).toHaveJsonApiPaginationMeta({ totalItems: 1 });
```

The whole setup is a module, two parser lines, a service and a controller: see [Getting started](https://elegantech.github.io/json-api-toolkit/nestjs/getting-started).

## Why this toolkit

- **No inheritance contract.** Any `@Entity()` with one decorator is a resource. The CRUD bases save code, and nothing requires them.
- **Strict by default.** Invalid input answers a `4xx` errors document: never a `500`, and never a `200` that dropped part of a write.
- **One declaration per fact.** What a field allows (read, write, filter, sort) is declared once, and the documents, the serializer, the query layer and OpenAPI all read it.
- **One filter dialect.** The same operators in the URL, in the code of a service and in the query builder of a test.
- **Checked against the specification.** A conformance suite exercises the NestJS package over HTTP against JSON:API 1.1, and the rules still open are [tracked in a milestone](https://github.com/elegantech/json-api-toolkit/milestone/1).

## Compatibility

Node.js 24 and later, NestJS 11 and 12, TypeORM 1.x: [the documentation](https://elegantech.github.io/json-api-toolkit/guide/what-is-the-toolkit#compatibility) has the detail.

The packages are pre-1.0: a minor release can change behavior, and the changelog of each package says how.

## Contributing

The [contributing guide](./CONTRIBUTING.md) covers setup, the tooling pipeline, commit conventions and releases. The documentation site is in [`apps/docs`](./apps/docs).

## License

Licensed under the [MIT License](./LICENSE).
