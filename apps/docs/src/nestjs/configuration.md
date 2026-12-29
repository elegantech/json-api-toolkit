# Configuring the module

`JsonApiModule` works imported as it is. `JsonApiModule.forRoot()` is the same module with options:

```ts
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

JsonApiModule.forRoot({
  validation: { errorStatus: HttpStatus.BAD_REQUEST, transform: true },
  negotiation: { noPreferenceAsJsonApi: true },
});
```

| Option | What it configures |
| --- | --- |
| `validation` | The global validation pipe: `errorStatus`, `transform`, `refuseUnknownMembers` and any other `ValidationPipeOptions` on top. |
| `negotiation` | How routes read `Accept` and the `Content-Type` of a body: see [Content negotiation](/nestjs/content-negotiation#relaxing-accept). |
| `legacyFilterNames` | Also accepts the `filter` names of earlier versions: see [Filtering](/nestjs/filtering#moving-from-the-names-of-earlier-versions). |
| `legacySparseFieldsets` | Serves the relationships a fieldset does not name, as earlier versions did: see [Query parameters](/nestjs/query-parameters#moving-from-earlier-versions). |

## `validation`

Three of its options need an explanation.

### `errorStatus`

The `status` member the error objects carry, **not** the status of the response. A validation failure always answers HTTP `422`, so any other value makes the document disagree with its own response.

A resource object of another type answers `409` and what clients cannot set `403`, and their errors carry that status whatever this is.

### `transform`

Decides whether the handler receives what validation produced: the DTO instance, or the output of the schema.

- It defaults to `true`, so `instanceof` holds and the methods of the DTO can be called.
- Set it to `false` for a plain object.
- It does **not** decide whether values are converted: `@Type(() => Number)` applies either way, so `page[size]=10` arrives as the number `10` even with it off.

### `refuseUnknownMembers`

Answers `422` to a member JSON:API does not define, such as `atributes` for `attributes`, with its place in `source.pointer`. By default [it is ignored](/nestjs/writing-resources#members-that-are-ignored), as the specification asks.

```ts
JsonApiModule.forRoot({
  validation: {
    refuseUnknownMembers: process.env.NODE_ENV !== 'production',
  },
});
```

- It is meant for the development of a client. An application does not conform to JSON:API while it is on.
- The members JSON:API does define are accepted either way: the @-members, a `lid`, an `included`.

## Import it once, at the root

The module is global. Both ways of importing it register exactly the same enhancers: the options travel through a token the module gives a default value and `forRoot` overrides, so there is no second global pipe, interceptor or filter either way.

The module exports that token, so the options also reach the incoming-headers guard that `@JsonApiController` attaches in your own modules.

::: warning

A `@JsonApiController` in an application that does not import the module fails at bootstrap. It does not negotiate with defaults nobody chose.

:::

## What cannot be configured here

Values read while classes are being decorated: the page size in the generated OpenAPI parameters, for one. Decoration runs long before any module is instantiated, so such an option would appear to work and silently not.
