---
'@elegantech/json-api-nestjs-typeorm': minor
---

Load the `include` paths that return to a resource type they have been through. `include=author.articles` and the `parent` of a category were dropped without an error: they are now loaded and their resources included, and the OpenAPI document lists them.

An `include` path chains up to three relationships, as in `comments.author.avatar`. A longer one answers `400`; it used to be loaded as long as no resource type came up twice.
