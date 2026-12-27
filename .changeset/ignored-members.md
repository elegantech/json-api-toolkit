---
'@elegantech/json-api-nestjs-typeorm': minor
---

Ignore the members JSON:API tells a server to ignore, instead of answering `422`. The ones it does not define are dropped from the document, the resource object, the relationships and the identifiers before the handler runs, and so are the @-members, also among the attributes. An `included` and the `lid` of a resource are accepted and have no effect. An attribute or a relationship the resource does not have is still a `422`, and the documents written by hand keep refusing what they do not declare.

`JsonApiModule.forRoot({ validation: { refuseUnknownMembers: true } })` answers `422` to the members JSON:API does not define, to catch a misspelled `attributes` while a client is being developed.

A relationship that names a resource only by its `lid` has a code of its own, `json-api/UNSUPPORTED_LOCAL_ID`. The errors of a relationship route point at the right place: `/data/0/id`, and no longer `/data/attributes/data/0/id`.
