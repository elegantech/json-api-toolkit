---
'@elegantech/json-api-nestjs-typeorm': minor
---

Remove `normalizeLegacyBody` from `/utils` and the legacy body types from `/types`. Nothing in the package used them: a request body has to be a JSON:API document, or a raw one declared with `@JsonApiRawBody()`.
