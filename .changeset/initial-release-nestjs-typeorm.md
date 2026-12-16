---
'@elegantech/json-api-nestjs-typeorm': minor
---

feat: Initial release of the JSON:API 1.1 server for NestJS 11/12 and TypeORM.

- `@JsonApiResource` and its field decorators on any `@Entity()` class, with no base class to extend.
- Serialization of resources, relationships and included resources.
- Query-string translation to TypeORM with strict validation: the `$` filter dialect, sorting, pagination, includes and sparse fieldsets.
- OpenAPI DTOs generated at runtime.
- JSON:API error documents for validation, routing and server errors.
- Content negotiation, with `406` and `415` responses.
- Optional CRUD bases.
