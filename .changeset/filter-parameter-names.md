---
'@elegantech/json-api-core': minor
'@elegantech/json-api-nestjs-typeorm': minor
'@elegantech/json-api-testing': minor
---

Give `filter` parameters names the specification allows. In a URL, dots nest and the second brackets hold the operator, without a `$`: `filter[age][gte]=18`, `filter[author.name][ilike]=jane`, `filter[or][0][status]=active`. The previous names, such as `filter[age][$gte]` and `filter[author][name]`, now answer `400` with the right spelling. `JsonApiModule.forRoot({ legacyFilterNames: true })` accepts both forms while clients move, until 1.0. Filters built in code keep their `$` operators. `jsonApiQuery` writes the new names, `source.parameter` and the OpenAPI document use them, and core exports `parseFilterParameters`, which translates them, and `formatFilterParameter`.
