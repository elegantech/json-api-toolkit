# Your first test

A first test in three steps, with the package [installed](/testing/#install) next to `vitest` and `supertest`.

## 1. Register the matchers

The Vitest entry calls `expect.extend` and types every matcher. Import it from a setup file:

```ts [vitest.setup.ts]
import '@elegantech/json-api-testing/vitest';
```

```ts [vitest.config.ts]
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'], // [!code highlight]
  },
});
```

With Jest or another runner, see [Matchers](/testing/matchers#jest-and-other-runners).

## 2. Create the agent

It wraps supertest, and presets the JSON:API headers of every request.

```ts [articles.spec.ts]
import { jsonApiAgent } from '@elegantech/json-api-testing/supertest';

const agent = jsonApiAgent(app.getHttpServer());
```

## 3. Check a response

The agent writes the query string, and the matchers check the answer against the specification.

```ts [articles.spec.ts]
it('lists the articles of an author', async () => {
  const response = await agent
    .get('/articles', {
      query: {
        filter: { author: { name: { $ilike: 'jane' } } },
        page: { size: 10 },
      },
    })
    .expect(200);

  // [!code highlight:5]
  expect(response).toHaveJsonApiContentType();
  expect(response.body).toBeJsonApiDocument();
  expect(response.body).toHaveJsonApiPaginationMeta({
    itemsPerPage: 10,
  });
});
```

## Where to go next

- [Matchers](/testing/matchers): each matcher and what its `expected` checks.
- [Validators and assertions](/testing/validators): the functions under the matchers, with no test runner.
- [Query strings](/testing/query-strings): the query the agent takes, on its own.
- [Supertest agent](/testing/supertest-agent): its headers, its methods and `with()`.
