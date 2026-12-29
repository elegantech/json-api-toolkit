---
'@elegantech/json-api-nestjs-typeorm': minor
---

Refuse the JSON:API media type written with a parameter it does not allow. A body sent as `application/vnd.api+json; charset=utf-8`, or with an `ext`, now answers `415`. An `Accept` whose JSON:API entries all have such a parameter, ask for an extension or are weighed `q=0` answers `406`. They were all served. The `detail` of the error names the parameter, a `profile` is still accepted and ignored, and a `Content-Type` that names two media types answers `415` where it was a server error.

Some HTTP clients add `charset=utf-8` to a JSON body on their own, and get the `415` on every write. Remove the parameter in the client, or let the application read past it with `JsonApiModule.forRoot({ negotiation: { ignoreCharset: true } })`: an application does not conform to JSON:API while that option is on.
