---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop removing the members of a to-many relationship when its replacement is refused. A `PATCH` to the relationship that names a resource that does not exist already answered `404`, but the members it had were gone. The replacement now runs in a transaction, so a refused one changes nothing.
