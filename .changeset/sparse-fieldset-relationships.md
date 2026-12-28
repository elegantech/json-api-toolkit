---
'@elegantech/json-api-nestjs-typeorm': minor
---

Leave out the relationships a sparse fieldset does not name. `fields[articles]=title` answered the title and every relationship of the article that was loaded; a relationship is now served only when the fieldset names it, in `data` and in `included` alike.

A client that reads a relationship adds its name to the fieldset of that type, as in `fields[articles]=title,author`. Asking for the resource with `include` keeps it in `included` and does not bring the relationship back, and a type with no fieldset is served whole, as before. The `fields` values of the OpenAPI document list the relationships.

`JsonApiModule.forRoot({ legacySparseFieldsets: true })` keeps serving them, for an application whose released clients read relationships their fieldset does not name. It will be removed in 1.0.

A fieldset that names a relationship no longer loads every column of the resource: the query selects the columns it names, and the foreign key a to-one relationship reads its linkage from.
