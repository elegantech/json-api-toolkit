---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop rejecting integer ids in request documents. Every id had to be a UUID, so a resource with an integer key could not be updated with a valid document, and no relationship could point at it. Ids now follow the primary key of their resource: a UUID for a `uuid` column, an integer written as a string for an integer one, any non-empty string otherwise. The OpenAPI schemas say the same.
