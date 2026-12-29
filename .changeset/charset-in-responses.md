---
'@elegantech/json-api-nestjs-typeorm': patch
---

Send the JSON:API media type with no `charset` on `@nestjs/platform-express`. Express added `; charset=utf-8` to the `Content-Type` of every response, and JSON:API allows no parameter other than `ext` and `profile`. Data and errors are now labelled `application/vnd.api+json` alone, as they already were on `@nestjs/platform-node`.

A client that compared the whole header with the old value compares it with the media type alone.
