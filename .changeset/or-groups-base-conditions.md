---
'@elegantech/json-api-core': patch
'@elegantech/json-api-nestjs-typeorm': minor
---

Apply the filters outside `or` to every group. `filter[a]=1&filter[or][0][b]=2&filter[or][1][c]=3` now means `a = 1 AND (b = 2 OR c = 3)`; it used to mean `a = 1 OR b = 2 OR c = 3`, so a group reached rows the other filters ruled out, including the ones `assertRequiredFilters` demands. A client that relied on the alternative moves that condition into a group of its own. Filters built in code with `$or` change the same way.
