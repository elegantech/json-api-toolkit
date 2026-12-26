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
| `validation` | The global validation pipe: `errorStatus`, `transform` and any other `ValidationPipeOptions` on top. |
| `negotiation` | How routes read `Accept`: see [Content negotiation](/nestjs/content-negotiation#relaxing-accept). |
| `legacyFilterNames` | Also accepts the `filter` names of earlier versions: see [Filtering](/nestjs/filtering#moving-from-the-names-of-earlier-versions). |

## `validation`

Two of its options are easy to misread.

### `errorStatus`

The `status` member the error objects carry, **not** the status of the response. A validation failure always answers HTTP `422`, so any other value makes the document disagree with its own response.

A resource object of another type answers `409` and an id in a document that creates a resource `403`, and their errors carry that status whatever this is.

### `transform`

Decides whether the handler receives what validation produced: the DTO instance, or the output of the schema.

- It defaults to `true`, so `instanceof` holds and the methods of the DTO can be called.
- Set it to `false` for a plain object.
- It does **not** decide whether values are converted: `@Type(() => Number)` applies either way, so `page[size]=10` arrives as the number `10` even with it off.

## Import it once, at the root

The module is global. Both ways of importing it register exactly the same enhancers: the options travel through a token the module gives a default value and `forRoot` overrides, so there is no second global pipe, interceptor or filter either way.

The module exports that token, so the options also reach the incoming-headers guard that `@JsonApiController` attaches in your own modules.

::: warning

A `@JsonApiController` in an application that does not import the module fails at bootstrap. It does not negotiate with defaults nobody chose.

:::

## What cannot be configured here

Values read while classes are being decorated: the page size in the generated OpenAPI parameters, for one. Decoration runs long before any module is instantiated, so such an option would appear to work and silently not.
