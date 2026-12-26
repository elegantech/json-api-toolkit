# Body and query parsing

The application sets up both parsers when it bootstraps, and this package registers none of its own.

How large a body may be, whether `rawBody` is kept, and which routes read the raw stream themselves (an authentication handler, a proxy) are decisions of the application, and a parser registered from a module could not see them.

## Bodies

Nest's default JSON parser reads `application/json` only, and a JSON:API document arrives as `application/vnd.api+json`. Register one parser for both:

```ts
app.useBodyParser('json', {
  type: ['application/json', 'application/vnd.api+json'],
});
```

Further options of the body parser (`limit`, …) go in the same object, and Nest applies the `rawBody` setting of the application to it.

## Query parameters

`filter[...]`, `page[...]` and `fields[...]` need a parser that nests bracketed keys, which neither adapter does by default.

::: code-group

```ts [platform-express]
import type { NestExpressApplication } from '@nestjs/platform-express';

const app = await NestFactory.create<NestExpressApplication>(AppModule);

app.set('query parser', 'extended');
```

```ts [platform-node]
import {
  type NestNodeApplication,
  NodeAdapter,
} from '@nestjs/platform-node';
// Installed in the application.
import qs from 'qs';

const app = await NestFactory.create<NestNodeApplication>(
  AppModule,
  new NodeAdapter({ querystringParser: (query) => qs.parse(query) })
);
```

:::

The `useBodyParser` call is the same on both adapters.

## A missing parser fails loudly

A body or a parameter that no parser read means a misconfigured application, not a malformed request. The incoming-headers guard answers `500` with no detail for the client, and the error it logs names what is missing. That error is also handed to the [server error reporter](/nestjs/reporting-server-errors).

Left to validation, the request would get an answer that blames the client:

| Left unparsed | What validation would have answered |
| --- | --- |
| A JSON:API body | `422`, as if the client had sent no document. |
| A bracketed parameter | `422` for `page[number]` as an unknown parameter, and a route that validates no query would ignore `fields` without a word. |
