---
'@elegantech/json-api-nestjs-typeorm': minor
---

Add a type argument to `getJsonApiCreateDto` and `getJsonApiUpdateDto` that types the `data` a handler reads from the body, so `body.data.attributes` and `body.data.relationships` no longer need a cast. The document it generates does not change, and leaving the argument out keeps the previous type.
