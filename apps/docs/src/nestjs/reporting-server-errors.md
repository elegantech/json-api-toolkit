# Reporting server errors

The catch-all filter logs every `5xx`, and can hand it to the error-tracking service of your choice.

Provide `JSON_API_SERVER_ERROR_REPORTER` and it is called once for each server error, after the log and before the response goes out. Leave it unprovided and nothing changes.

```ts
import {
  JSON_API_SERVER_ERROR_REPORTER,
  type IJsonApiServerErrorReporter,
} from '@elegantech/json-api-nestjs-typeorm/errors';

@Global() // [!code highlight]
@Module({
  providers: [
    {
      provide: JSON_API_SERVER_ERROR_REPORTER, // [!code highlight]
      useValue: {
        report: (exception, status, host) => {
          // `host` is untouched: read what you report from it.
        },
      } satisfies IJsonApiServerErrorReporter,
    },
  ],
  exports: [JSON_API_SERVER_ERROR_REPORTER],
})
export class ErrorReportingModule {}
```

- **`@Global()` is not optional.** Global filters are instantiated inside the injector of `JsonApiModule`, so a provider scoped to a feature module is invisible to them.
- **Only `status >= 500` reaches the reporter.** The `4xx` paths never do, the structural `EntityNotFoundError → 404` mapping included: they are answers, not failures.
- **It is called synchronously**, while the response is being formed. Do not block on I/O, and do not throw: a reporter that fails replaces the error the client was about to receive.

## What the log line holds

The stack of the error, followed by one `caused by:` block for each link of its `cause` chain. An exception that wraps an upstream failure still says which call failed and why.

`JsonApiHttpException` takes Nest's `HttpExceptionOptions` as its third argument for exactly that:

```ts
import {
  JsonApiHttpException,
} from '@elegantech/json-api-nestjs-typeorm/errors';

throw new JsonApiHttpException(
  {
    status: '502',
    code: 'UPSTREAM_UNAVAILABLE',
    detail: 'The catalog did not answer.',
  },
  HttpStatus.BAD_GATEWAY,
  { cause: error } // [!code highlight]
);
```

The original error stays on the exception, and the response body never carries it.

`formatErrorChain` builds that text, for a filter or a logger of your own:

```ts
import {
  formatErrorChain,
} from '@elegantech/json-api-nestjs-typeorm/errors';
```

::: tip What is never logged

The formatter reads stacks and messages only, never the other properties of an error. That is where a database error keeps the parameters of the statement, and an HTTP client error the request it sent.

The filter logs that text and not the error object, because the error serializer of a logger would copy every enumerable property.

:::

## Why the catch-all filter

Nest runs only the first filter whose `@Catch` matches. That makes the catch-all the one point that knows both the final status and the `404` mapping above.
