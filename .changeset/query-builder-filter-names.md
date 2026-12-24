---
'@elegantech/json-api-testing': minor
---

fix: Write the filters of `jsonApiQuery` with the names the specification allows: `filter[age][gte]=18`, not `filter[age][$gte]=18`. The object it takes does not change. An earlier version of the server does not read the new names.
