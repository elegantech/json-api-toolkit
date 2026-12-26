<div align="center">

# @elegantech/json-api-testing

**Test any [JSON:API](https://jsonapi.org) service against the specification.**

Validators, assertions that narrow types and `expect` matchers, plus a typed query builder and a supertest agent for services that speak the toolkit's dialect.

[![Documentation](https://img.shields.io/badge/docs-online-blue?logo=vitepress&logoColor=white)](https://elegantech.github.io/json-api-toolkit/testing/) [![npm](https://img.shields.io/npm/v/@elegantech/json-api-testing)](https://www.npmjs.com/package/@elegantech/json-api-testing) [![CI](https://img.shields.io/github/actions/workflow/status/elegantech/json-api-toolkit/code-review.yml?branch=main&label=CI)](https://github.com/elegantech/json-api-toolkit/actions/workflows/code-review.yml) [![Node.js](https://img.shields.io/node/v/@elegantech/json-api-testing)](https://nodejs.org) [![License: MIT](https://img.shields.io/npm/l/@elegantech/json-api-testing)](./LICENSE)

</div>

- **Works against any JSON:API service.** The spec helpers assume nothing about the toolkit. What belongs to it, the filter dialect and the pagination meta, is kept apart.
- **Every issue at once.** A failure lists each violation with the path of the member at fault.
- **JSON:API 1.1 and 1.0.** One option switches the rules that differ.

## Install

```sh
pnpm add -D @elegantech/json-api-testing
```

Requires Node.js 24 or later. `vitest` and `supertest` are optional: install the one whose tools you use.

## What it offers

- **[Matchers](https://elegantech.github.io/json-api-toolkit/testing/matchers)** for `expect`, typed for Vitest: a value is a valid document, a resource object or an error document, a response carries the JSON:API media type, a collection has its pagination links.
- **[Validators and assertions](https://elegantech.github.io/json-api-toolkit/testing/validators)** that need no test runner. A validator returns the violations it found, and an assertion throws and narrows the type.
- **[A query builder](https://elegantech.github.io/json-api-toolkit/testing/query-strings)**, `jsonApiQuery`: a typed query, filter included, into the string a URL takes.
- **[A supertest agent](https://elegantech.github.io/json-api-toolkit/testing/supertest-agent)**, `jsonApiAgent`, which presets the JSON:API headers and writes the query string.

## Quick start

Register the matchers from a setup file of Vitest:

```ts
// vitest.setup.ts
import '@elegantech/json-api-testing/vitest';
```

Then drive the service with the agent and check what it answers:

```ts
// articles.spec.ts
import { jsonApiAgent } from '@elegantech/json-api-testing/supertest';

const agent = jsonApiAgent(app.getHttpServer());

it('lists the articles of an author', async () => {
  const response = await agent
    .get('/articles', {
      query: {
        filter: { author: { name: { $ilike: 'jane' } } },
        page: { size: 10 },
      },
    })
    .expect(200);

  expect(response).toHaveJsonApiContentType();
  expect(response.body).toBeJsonApiDocument();
  expect(response.body).toHaveJsonApiPaginationMeta({
    itemsPerPage: 10,
  });
});
```

**[Your first test](https://elegantech.github.io/json-api-toolkit/testing/getting-started)** has each step, and what to do with Jest or another runner.

## License

Licensed under the [MIT License](./LICENSE).
