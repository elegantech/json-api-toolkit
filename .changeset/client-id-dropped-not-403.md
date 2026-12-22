---
'@elegantech/json-api-nestjs-typeorm': minor
---

Stop dropping the id a client sends to create a resource. A `POST` whose resource object carried an `id` answered `201` and created the resource under another one; it now answers `403`, code `json-api/CLIENT_GENERATED_ID`, with `source.pointer` at `/data/id`. The create document no longer documents an `id`, and `CrudServiceBase.create` refuses one too.
