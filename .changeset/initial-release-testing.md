---
'@elegantech/json-api-testing': minor
---

feat: Initial release of the testing utilities for JSON:API services.

- Validators and throwing assertions for documents, resource objects, resource identifiers, error objects and the `Content-Type` header.
- `expect` matchers, registered and typed for Vitest through `@elegantech/json-api-testing/vitest`.
- `jsonApiQuery`, a typed query-string builder for the toolkit filter dialect.
- `jsonApiAgent`, a supertest agent that presets the JSON:API headers.
