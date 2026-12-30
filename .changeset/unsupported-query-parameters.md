---
'@elegantech/json-api-nestjs-typeorm': minor
---

Answer `400` to a query parameter a route does not read, with the code `json-api/UNSUPPORTED_QUERY_PARAMETER` and the parameter in `source.parameter`. A parameter the class of the query does not declare, such as an unknown one or `sort` for a single resource, answered `422` with the code `whitelistValidation`. A route whose handler declares no query, such as the relationship ones, ignored every parameter, and now refuses them. A parameter the route reads, with a value that is wrong, is still a `422`.

In a client: drop the parameters a route used to ignore, which now fail, and tell this error by the new status and code where it was told by `422` or `whitelistValidation`.

In a backend: a route that has to keep taking parameters declares them in its handler, with `@JsonApiCollectionQueryParams()`, `@JsonApiResourceQueryParams()` or a `@Query()` of its own class. That includes a handler that read the query some other way, such as from the request. A test that expected the `422` expects the `400`.
