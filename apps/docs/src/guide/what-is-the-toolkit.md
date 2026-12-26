# What is the toolkit?

Elegant JSON:API Toolkit is a set of packages to build and test [JSON:API 1.1](https://jsonapi.org) services in TypeScript: an implementation for NestJS and TypeORM, the tools to test any JSON:API service, and the types and the filter dialect both stand on.

## The packages

| Package | What it is |
| --- | --- |
| [`@elegantech/json-api-nestjs-typeorm`](/nestjs/) | JSON:API for NestJS 11/12 and TypeORM: resources from entities, query translation, strict validation, OpenAPI. |
| [`@elegantech/json-api-testing`](/testing/) | Spec validators, `expect` matchers, a typed query builder and a supertest agent. |
| [`@elegantech/json-api-core`](/core/) | Types, constants and utilities, plus the filter dialect. |

The three share one line of versions: a package is released only when it changes, and equal numbers were released together.

## Why this toolkit

- **No inheritance contract.** Any `@Entity()` with one decorator is a resource. The CRUD bases save code, and nothing requires them.
- **Strict by default.** Invalid input answers a `4xx` errors document: never a `500`, and never a `200` that dropped part of a write.
- **One declaration per fact.** What a field allows (read, write, filter, sort) is declared once, and the documents, the serializer, the query layer and OpenAPI all read it.
- **One filter dialect.** The same operators in the URL, in the code of a service and in the query builder of a test.
- **Checked against the specification.** A conformance suite exercises the NestJS package over HTTP against JSON:API 1.1, and the rules still open are [tracked in a milestone](https://github.com/elegantech/json-api-toolkit/milestone/1).

## Compatibility

|               | Supported                                                           |
| ------------- | ------------------------------------------------------------------- |
| Node.js       | 24 and later (24.11 for the NestJS package)                         |
| NestJS        | 11 and 12                                                           |
| TypeORM       | 1.x                                                                 |
| HTTP adapters | `@nestjs/platform-express`, `@nestjs/platform-node` (Nest 12.3+)    |
| Test runners  | Vitest 5 with typed matchers; any other one through `expect.extend` |

The packages are pre-1.0: a minor release can change behavior, and the changelog of each package says how.

## Where to start

- [Getting started](/nestjs/getting-started): a resource served in five steps.
- [Your first test](/testing/getting-started): the matchers and the agent, in three.
- [The filter dialect](/core/filter-dialect): what a client can ask for, and how it is written in code.
