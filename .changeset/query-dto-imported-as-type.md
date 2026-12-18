---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop answering `500` to sparse fieldsets when the query DTO is imported as a type. `@JsonApiCollectionQueryParams` and `@JsonApiResourceQueryParams` took the class to validate from the decorator metadata, which holds `Object` for a class imported with `import type`, so the query reached the handler neither validated nor transformed: `fields` and an invalid `page` answered `500`, and unknown parameters were ignored. They now validate against `JsonApiQueryParamsDto` and `JsonApiSingleQueryParamsDto` in that case, and a subclass declared on the parameter is still used as is.
