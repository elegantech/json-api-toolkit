---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop answering `500` to a to-many relationship with a member that is already linked. A `POST` to a many-to-many relationship now links the members that are missing and succeeds when all of them are there. Naming a soft-deleted member that is still linked no longer fails either, in a `POST` or in an update.
