# Supertest agent

`jsonApiAgent` wraps supertest and presets the content negotiation headers: `Accept` on every request, and `Content-Type` on the ones that send a document.

Each method returns supertest's `Test`, so `.expect()` and the rest keep working:

```ts
import { jsonApiAgent } from '@elegantech/json-api-testing/supertest';

const agent = jsonApiAgent(app.getHttpServer(), { bearer: token });

await agent
  .get('/articles', { query: { filter: { status: 'published' } } })
  .expect(200);
await agent
  .post('/articles', {
    data: { type: 'articles', attributes: { title: 'Hello' } },
  })
  .expect(201);
await agent.patch('/articles/1', {
  data: { type: 'articles', id: '1', attributes: { title: 'Bye' } },
});
await agent.delete('/articles/1').expect(204);

const admin = agent.with({ bearer: adminToken });
```

- **The target** is anything supertest accepts: an `http.Server`, a request listener or a URL.
- **`get`** takes a `query` in the shape [`jsonApiQuery`](/testing/query-strings) serializes.
- **`headers`** in the defaults are applied after the presets, so they can override `Accept` and `Content-Type`. `bearer` sets `Authorization` last.
- **`with()`** derives an agent for the same target: it merges `headers` and replaces `bearer`.
