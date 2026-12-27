---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop answering `500` to a relationship with an integer id too large for the key of its resource, such as `{ "type": "tags", "id": "99999999999999" }`. Creating a resource, updating it and adding or replacing the members of a to-many relationship now answer `404` with the code `json-api/RELATED_RESOURCE_NOT_FOUND`, as for any other resource that does not exist. A `DELETE` to a to-many relationship takes such a member as already missing and succeeds.
