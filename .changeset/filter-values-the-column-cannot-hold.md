---
'@elegantech/json-api-nestjs-typeorm': minor
---

Stop answering `500` to a filter with a value its column cannot hold. `filter[id]=first`, `filter[createdAt][gte]=nope` and the like now answer `422`, with the parameter in `source.parameter` and the reason in `detail`. The code is the one the validation of a body gives to the same mistake: `isInt`, `isNumber`, `isBoolean`, `isEnum`, `isIso8601`, `isJson` or `isArray`, next to the current `isUuid`. `like` and `ilike` on a column that is not text answer `422` too.

Some values PostgreSQL converts are refused as well: dates that are not ISO 8601, such as `today` or `12/27/2026`, booleans other than `true`, `false`, `1` and `0`, and integers that are not written in digits, such as `5.0`. `isnull` takes only those four booleans; any other value used to count as `false`.

`buildWhere`, `buildFindManyOptions` and `buildFindOneOptions` take the `EntityManager` as an optional last argument, to know how large a number each column can hold. `CrudServiceBase` passes it.
