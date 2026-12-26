# NestJS overview

`@elegantech/json-api-nestjs-typeorm` is the [JSON:API 1.1](https://jsonapi.org) implementation for NestJS and TypeORM. Decorate an entity and serve it with filtering, sorting, pagination, compound documents, strict validation and OpenAPI documentation.

- **Any `@Entity()` is a resource.** One decorator and no base class to extend. The CRUD bases are optional.
- **The query string becomes a TypeORM query.** `filter` with 16 operators, relation paths and `or` groups, plus `sort`, `page`, `include` and sparse `fields`, all checked against the entity.
- **Bad input is a `4xx`, never a `500`.** Nor a `200` that dropped part of a write without a word. The answer is always a JSON:API errors document.
- **Field access declared once.** `@JsonApiResourceField` says what is readable, writable, filterable and sortable, and every layer obeys it.
- **Row-level scoping.** Bound a collection in the service or for each caller, and no filter reaches past it.
- **Your schema library.** Zod, Valibot or ArkType through Standard Schema, on NestJS 12.

## Install

::: code-group

```sh [nub]
nub add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [pnpm]
pnpm add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [npm]
npm add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [yarn]
yarn add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [bun]
bun add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

:::

| Requirement                      | Version                        |
| -------------------------------- | ------------------------------ |
| Node.js                          | `>=24.11`, as TypeORM requires |
| `@nestjs/common`, `@nestjs/core` | `^11.0.2` or `^12.0.2`         |
| `@nestjs/swagger`                | `^11.4.4` or `^12`             |
| `@nestjs/mapped-types`           | `^2.1` or `^12`                |
| `typeorm`                        | `^1`                           |

The other peer dependencies are the ones a NestJS application already has: `class-validator`, `class-transformer`, `rxjs` and `reflect-metadata`.

### HTTP adapters

`@nestjs/platform-express`, or `@nestjs/platform-node` from Nest 12.3 on: the suite runs on both. The package imports neither, so an application installs only the one it uses.

The `405` handling reads the router of each of them, so on any other adapter a method a path is not served under answers a plain `404`.

## Where to start

- [Getting started](/nestjs/getting-started): a resource served in five steps.
- [Routes](/nestjs/routes): the decorator and the service method of each operation.
- [Query parameters](/nestjs/query-parameters): what a client can ask for with no code per resource.
- [Errors at a glance](/nestjs/errors): the status each kind of invalid request answers.
