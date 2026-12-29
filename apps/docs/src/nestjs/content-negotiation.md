# Content negotiation

Every route under `@JsonApiController` negotiates strictly:

| Request | Response |
| --- | --- |
| `Accept` names `application/vnd.api+json` | Served as JSON:API. |
| `Accept` without it: missing, empty, `*/*` or `application/json` | `406 Not Acceptable` |
| `Accept` where every JSON:API entry has a parameter other than `profile`, such as `charset` or `ext` | `406 Not Acceptable` |
| A body not sent as `application/vnd.api+json` | `415 Unsupported Media Type` |
| A body sent as it with a parameter other than `profile`, such as `charset` or `ext` | `415 Unsupported Media Type` |
| Both sides at once | `400 Bad Request`, with both errors |

`406` describes what the client can receive, and `415` what it sent. When both fail, JSON:API asks for the most generally applicable `4xx`.

JSON:API [allows two parameters](https://jsonapi.org/format/1.1/#content-negotiation-servers) on its media type, and the `detail` of the error names the one that is refused:

- **A `profile` is accepted and ignored**: none is applied.
- **An `ext` is refused**, because an extension has to be applied and none is supported.
- **Any other parameter is refused**, `charset` included.
- **The `q` of an `Accept` entry is its weight**, not a parameter. An entry weighed `q=0` is one the client rules out.

A response is labelled `application/vnd.api+json` and nothing else, data and errors alike. JSON:API [allows no parameter](https://jsonapi.org/format/1.1/#media-type-parameter-rules) other than `ext` and `profile`, so the `charset` Express adds to every body is removed.

## Relaxing `Accept`

Two `forRoot()` options, both off by default, are for clients that cannot send the JSON:API media type: an API reference UI that tries out a request, a generic JSON client.

```ts
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

JsonApiModule.forRoot({
  negotiation: {
    noPreferenceAsJsonApi: true,
    plainJsonAsJsonApi: true,
  },
});
```

| Option                  | Serves JSON:API to…                                                       |
| ----------------------- | ------------------------------------------------------------------------- |
| `noPreferenceAsJsonApi` | a request that states no preference: no `Accept`, an empty one, or `*/*`. |
| `plainJsonAsJsonApi`    | an `Accept` that is exactly `application/json`.                           |

Neither of them relaxes the `Content-Type` side.

## Clients that add a `charset`

Some HTTP clients add `charset=utf-8` to the `Content-Type` of a JSON body on their own, and get a `415` on every write. Where the client cannot be changed, the application reads past the parameter:

```ts
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

JsonApiModule.forRoot({ negotiation: { ignoreCharset: true } });
```

- **It reads past `charset` alone**, in `Content-Type` and in `Accept`. Any other parameter is still refused.
- **It is off by default**, and an application does not conform to JSON:API while it is on.
- **A response never carries one**, with the option or without it.

## The media type of errors

Errors are always a JSON:API errors document, whichever filter produces them. Only their `Content-Type` follows `Accept`:

- `application/json` when the client accepts that and not `application/vnd.api+json`, so a client refused with `406` can still read why.
- `application/vnd.api+json` otherwise, since RFC 9110 lets a server disregard an `Accept` it cannot satisfy.

`resolveErrorMediaType(request)` makes that choice, for the filters of an application:

```ts
import {
  resolveErrorMediaType,
} from '@elegantech/json-api-nestjs-typeorm/utils';
```

## Routes that do not serve JSON:API

A route that serves something else, such as an OpenAPI document or a file, declares what it produces with `@Produces()`, on the handler or on the whole controller:

```ts
import {
  Produces,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

@Get('openapi.json')
@Produces('application/json') // [!code highlight]
getOpenApiDocument(): OpenAPIObject {
  return this.document;
}
```

- The interceptor passes its response through untouched, even when the client asks for JSON:API.
- The incoming-headers guard stands aside, so such a route can live under `@JsonApiController`.
- `ProducesGuard` answers `406` when `Accept` does not admit the declared type. A missing `Accept`, or a wildcard that covers the type, is admitted.
