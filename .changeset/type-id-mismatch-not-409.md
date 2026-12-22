---
'@elegantech/json-api-nestjs-typeorm': minor
---

Stop accepting write documents meant for another resource. A `type` the endpoint does not serve answered `422`, and an update whose `data.id` was not the id of the resource it updates answered `200` and updated the resource in the URL; both now answer `409`, with `source.pointer` at `/data/type` or `/data/id`. A resource object without `type` took the endpoint's, and an update without `id` went through; both are now refused with `422`. The identifiers inside `relationships` are unchanged. The `data` of the generated documents is now a `JsonApiResourceObjectDto`, built by `buildJsonApiResourceObjectDtoClass`, instead of a `JsonApiResourceIdentifierDto`.
