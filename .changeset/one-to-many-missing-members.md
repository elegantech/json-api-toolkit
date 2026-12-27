---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop ignoring the resources that do not exist in a one-to-many relationship. Naming one got a successful answer and linked nothing, and updating the resource or replacing the relationship also unlinked the members it had. Creating a resource, updating it and adding or replacing the members of the relationship now answer `404` with the code `json-api/RELATED_RESOURCE_NOT_FOUND`, as in a many-to-many, and nothing changes. The same goes for a one-to-one whose foreign key is on the other side.

Creating a resource that links to a missing one through a relation with `cascade` answers that `404` too. It used to insert the missing resource, with the id the client sent.

Both checks cost a query for each such relationship the document names.
