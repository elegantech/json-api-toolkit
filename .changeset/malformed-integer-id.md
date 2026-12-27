---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop answering `500` to an id in the URL that an integer key could never hold. `/articles/first` and, on PostgreSQL and CockroachDB, `/articles/99999999999999` now answer `404` without running a query, in every operation of `CrudServiceBase`. An id is digits with an optional sign, as in a document, so spellings PostgreSQL converts, such as `+1` or `0x1`, answer `404` too. `assertResolvableId` checks the same, and takes the `EntityManager` as an optional third argument to know the size of the column.

The code of these errors is `json-api/INVALID_RESOURCE_ID`, and the `detail` gives the reason, so a client can tell an id it built wrong, such as `undefined`, from a resource that does not exist. A malformed id of a `uuid` key, which already answered `404` with the code `EntityNotFound`, has the new code too.
