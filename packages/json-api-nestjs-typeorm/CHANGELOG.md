# @elegantech/json-api-nestjs-typeorm

## 0.1.1

### Other Changes

- Add `keywords`, `author`, `homepage` and `bugs` to the package manifest. ([`43c3716`](https://github.com/elegantech/json-api-toolkit/commit/43c371640154aae19419622f1130423d2e115886))

### Dependencies

- @elegantech/json-api-core@0.1.1

## 0.1.0

### Features

- Initial release of the JSON:API 1.1 server for NestJS 11/12 and TypeORM. ([`321707c`](https://github.com/elegantech/json-api-toolkit/commit/321707c8d79e39c32bce9eb2a2efed8375625795))

  - `@JsonApiResource` and its field decorators on any `@Entity()` class, with no base class to extend.
  - Serialization of resources, relationships and included resources.
  - Query-string translation to TypeORM with strict validation: the `$` filter dialect, sorting, pagination, includes and sparse fieldsets.
  - OpenAPI DTOs generated at runtime.
  - JSON:API error documents for validation, routing and server errors.
  - Content negotiation, with `406` and `415` responses.
  - Optional CRUD bases.

### Dependencies

- @elegantech/json-api-core@0.1.0
