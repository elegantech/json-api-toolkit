# Validation

`JsonApiValidationPipe`, which `JsonApiModule` registers globally, validates request bodies and query parameters. It takes two kinds of contract and reports both the same way:

- Status `422`, with one error for each failure.
- The member at fault in `source.pointer` (bodies) or `source.parameter` (query and path).

The `409` and the `403` of [Writing resources](/nestjs/writing-resources) are the exceptions, and so is the `400` of a document that gets both a `403` and a `422`.

## Class DTOs

The default, validated with class-validator. The generated create and update documents are class DTOs.

A generated document is built at runtime, so TypeScript only knows the `type` and the `id` of its `data`. Declare the rest as a type argument, picked from the entity:

```ts [create-article.dto.ts]
import {
  getJsonApiCreateDto,
} from '@elegantech/json-api-nestjs-typeorm/dto';

interface ICreateArticleDocument {
  data: {
    type: string;
    attributes?: Pick<Article, 'title'> & { publishedAt?: string };
  };
}

// [!code highlight:3]
export class CreateArticleDto extends getJsonApiCreateDto<
  ICreateArticleDocument
>(Article) {}
```

The handler then reads the body typed:

```ts [articles.controller.ts]
import {
  JsonApiBody,
  JsonApiCreateResource,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

@JsonApiCreateResource(Article)
create(@JsonApiBody() body: CreateArticleDto) { // [!code highlight]
  // `body.data.attributes?.title` is typed.
  return this.service.create(body);
}
```

- `getJsonApiUpdateDto` takes the same argument.
- It is only a type: the entity and the options still decide what the document accepts.
- The body reaches the handler as it was sent, so a date column is written as the `string` it is in JSON.

## Standard Schemas

Zod, Valibot, ArkType or anything else that implements [Standard Schema](https://github.com/standard-schema/standard-schema) works on **NestJS 12**, which carries the schema on the parameter metadata:

```ts
import { z } from 'zod';

const createArticle = z.object({
  data: z.object({
    type: z.literal('articles'),
    attributes: z.object({ title: z.string().min(1) }),
  }),
});

@Post()
create(
  @Body({ schema: createArticle }) body: z.infer<typeof createArticle> // [!code highlight]
) {
  return this.service.create(body);
}
```

- **The path of an issue becomes the pointer**: `['data', 'attributes', 'title']` is reported at `/data/attributes/title`, and `meta.value` echoes the member that failed.
- **These errors have no `code`.** An issue carries no machine-readable identifier, as a class-validator constraint does.
- **No `design:*` metadata is read** in this branch, so it behaves the same with `tsc` or SWC, and with or without the `@nestjs/swagger` CLI plugin.

### What reaches the handler

The output of the schema, with its coercions, defaults and `.transform()`. The class branch defaults to `transform: false` instead, because a JSON:API document is checked and not rebuilt.

Pass `transform: false` to the pipe to keep the raw request value: an explicit setting governs both branches.

### Raw bodies

`@JsonApiRawBody()` marks a DTO _class_ as a flat body with no envelope, so its pointers start at the body itself (`/credentials/password`). For a schema, `jsonApiRawBodySchema()` wraps the declaration in place:

```ts
import {
  jsonApiRawBodySchema,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

const credentials = jsonApiRawBodySchema(
  z.object({ password: z.string().min(1) })
);
```
