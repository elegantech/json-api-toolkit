# Errors at a glance

Invalid input never reaches the database to come back as a `500`, and a write is never answered with a `200` that dropped part of it. Every answer below is a JSON:API errors document.

| The request… | Answers | `code` |
| --- | --- | --- |
| names a field or a relation the resource does not have, or does not let clients filter or sort by | `400` |  |
| spells a `filter` parameter with a name the specification does not allow | `400` |  |
| has a query parameter the route [does not read](/nestjs/query-parameters#what-is-refused) | `400` | `json-api/UNSUPPORTED_QUERY_PARAMETER` |
| leaves out a filter the route requires | `400`, or `403` | `json-api/REQUIRED_FILTER` |
| creates a resource and names its `id` | `403` | `json-api/CLIENT_GENERATED_ID` |
| sets a field the resource serves and clients cannot write | `403` | `json-api/READ_ONLY_FIELD` |
| addresses a resource that does not exist, or that the caller does not reach | `404` | `EntityNotFound` |
| has an id in the URL that the key of the resource could never hold | `404` | `json-api/INVALID_RESOURCE_ID` |
| links to a resource that does not exist | `404` | `json-api/RELATED_RESOURCE_NOT_FOUND` |
| links to a resource by its `lid` alone | `422` | `json-api/UNSUPPORTED_LOCAL_ID` |
| uses a method the path is not served under | `405` |  |
| has an `Accept` that rules out JSON:API, or names it only with a parameter that is [not allowed](/nestjs/content-negotiation) | `406` |  |
| carries a document of another `type` | `409` | `MatchesResourceType` |
| updates a resource with the `id` of another | `409` | `json-api/RESOURCE_ID_MISMATCH` |
| sends a body that is not JSON:API, or labels it with a parameter that is [not allowed](/nestjs/content-negotiation) | `415` |  |
| fails validation | `422` | `whitelistValidation`, or the constraint that failed |
| filters with an operator the type of the column does not take | `422` | `IsJsonApiFilter` |
| filters with a [value the column cannot hold](/nestjs/filtering#values-that-are-refused) | `422` | The constraint that failed, such as `isInt` |
| unlinks a relationship the resource cannot exist without | `422` | `json-api/REQUIRED_RELATIONSHIP` |

A document with several problems gets all of them in one answer. When some are a `403` and others a `422`, the answer is a `400` and each error keeps its own `status`. A `409` comes alone.

`source.pointer` names the member at fault in a body, and `source.parameter` the one in the query or the path.

Where each row is explained:

- Queries: [Query parameters](/nestjs/query-parameters), [Filtering](/nestjs/filtering) and [Scoping collections](/nestjs/scoping-collections).
- Bodies: [Writing resources](/nestjs/writing-resources) and [Validation](/nestjs/validation).
- Headers: [Content negotiation](/nestjs/content-negotiation).

## The codes of this package

The ones under `json-api/` are exported as `JSON_API_ERROR_CODES`, for a client or a test to compare against. Each key is the code without its prefix:

```ts
import {
  JSON_API_ERROR_CODES,
} from '@elegantech/json-api-nestjs-typeorm/errors';

expect(response.body).toHaveJsonApiErrors([
  { code: JSON_API_ERROR_CODES.CLIENT_GENERATED_ID },
]);
```

| Code | Status | Raised when |
| --- | --- | --- |
| `json-api/REQUIRED_FILTER` | `400`, or `403` | A collection is queried without a filter the route requires. |
| `json-api/CLIENT_GENERATED_ID` | `403` | A document that creates a resource names its `id`. |
| `json-api/INVALID_RESOURCE_ID` | `404` | The id in the URL is not one the resource could have, such as `/articles/undefined`. |
| `json-api/READ_ONLY_FIELD` | `403` | A document sets a field the resource serves and clients cannot write. |
| `json-api/RELATED_RESOURCE_NOT_FOUND` | `404` | A write links to a resource that does not exist. |
| `json-api/RESOURCE_ID_MISMATCH` | `409` | An update carries an `id` that is not the one of its resource. |
| `json-api/UNSUPPORTED_QUERY_PARAMETER` | `400` | The query has a parameter the route does not read. |
| `json-api/UNSUPPORTED_LOCAL_ID` | `422` | A relationship names a resource by its `lid`, without its `id`. |
| `json-api/REQUIRED_RELATIONSHIP` | `422` | A `PATCH` unlinks a relationship the resource requires. |

## Your own codes

Any `HttpException` that reaches the catch-all filter becomes a JSON:API errors document. If it carries the `errorCode` of NestJS 12, that lands on the `code` member, which is what JSON:API defines it for: "an application-specific error code, expressed as a string value".

```ts
throw new BadRequestException('Password is too weak', {
  errorCode: 'WEAK_PASSWORD',
});
```

```json
{
  "errors": [
    {
      "status": "400",
      "code": "WEAK_PASSWORD",
      "title": "BadRequestException",
      "detail": "Password is too weak"
    }
  ]
}
```

- `code` is left out when the exception carries none.
- An exception whose body is already a JSON:API errors document (anything that throws `JsonApiHttpException`) passes through untouched, so it keeps the `code` it set.

## The media type of an error

Errors are always a JSON:API errors document, whichever filter produces them. Only their `Content-Type` follows `Accept`: see [Content negotiation](/nestjs/content-negotiation#the-media-type-of-errors).
