---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop answering `500` to a relationship with a resource that does not exist. A create, an update and a write to a to-many relationship now answer `404`, with one error for each missing resource: code `json-api/RELATED_RESOURCE_NOT_FOUND` and `source.pointer` at the `id` that names it. A foreign key that fails for any other reason, such as a delete of a resource others still reference, is still a `500`.
