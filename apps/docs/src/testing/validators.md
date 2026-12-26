# Validators and assertions

The matchers are built on these two, which need no test runner.

| Checks                     | Validator                           | Assertion                         |
| -------------------------- | ----------------------------------- | --------------------------------- |
| Top-level document         | `validateJsonApiDocument`           | `assertJsonApiDocument`           |
| Resource object            | `validateJsonApiResourceObject`     | `assertJsonApiResourceObject`     |
| Resource identifier object | `validateJsonApiResourceIdentifier` | `assertJsonApiResourceIdentifier` |
| Error object               | `validateJsonApiErrorObject`        | `assertJsonApiErrorObject`        |
| `Content-Type` header      | `validateJsonApiContentType`        | `assertJsonApiContentType`        |

## Validators

A validator returns the violations of the specification it found, and an empty array means the value is valid:

```ts
import { validateJsonApiDocument } from '@elegantech/json-api-testing';

validateJsonApiDocument({ data: [{ id: '1' }] });
// [
//   {
//     path: '$.data[0].type',
//     message: 'must be a non-empty string',
//     spec: 'document-resource-object-identification',
//   },
// ]
```

Each issue has the `path` of the member at fault, a `message`, and in `spec` the rule of the specification it breaks.

## Assertions

An assertion throws an `Error` that lists every issue, one per line, and narrows the type of the value it checked:

```ts
import { assertJsonApiDocument } from '@elegantech/json-api-testing';

assertJsonApiDocument(body);
// `body` is a `JsonApiDocument` from here on.
```

## Specification version

Both take `{ version: '1.0' }`, and the default is `'1.1'`. The version decides, among other rules, whether `lid` identifies a resource and which media type parameters are allowed.
