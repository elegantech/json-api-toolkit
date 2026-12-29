---
'@elegantech/json-api-core': minor
---

Add `parseMediaTypes`, which reads the media types of an `Accept` or a `Content-Type` with their parameters, and `findJsonApiContentTypeDefect` and `findJsonApiAcceptDefect`, which say why a request header cannot be taken as the JSON:API media type: a parameter other than `ext` and `profile`, an extension, more than one media type. `includesJsonApiMediaType` still ignores the parameters.
