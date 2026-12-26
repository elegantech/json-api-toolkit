# Documenting fields

The OpenAPI documents are generated at runtime from the metadata of the entity. `@JsonApiResourceField` adds what the metadata cannot know.

`description`, `example` (or `examples` for several) and `deprecated` reach the schema of every document that declares the field: the served resource object, the create document and the update one. They change nothing at runtime.

```ts
import {
  JsonApiResourceField,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

@Column({ type: 'varchar' })
// [!code highlight:4]
@JsonApiResourceField({
  description: 'Headline shown in listings.',
  example: 'Hello, world',
})
title?: string;

@Column({ type: 'varchar' })
@JsonApiResourceField({ examples: ['draft', 'published'] }) // [!code highlight]
status?: string;

@ManyToOne(() => Author)
// [!code highlight:4]
@JsonApiResourceField({
  readOnly: 'onUpdate',
  description: 'Who wrote it.',
})
author?: Relation<Author>;
```

- **`example` or `examples`, not both.** Declaring the two throws when the class is defined.
- **A relationship takes `description` and `deprecated` only**, since its linkage has a fixed shape. An example on one throws when a document is built.

## Not `@ApiProperty`

An `@ApiProperty` on an entity is not read. The generated documents own their schema: type and format come from the column, requiredness and `readOnly` / `writeOnly` from the [field access](/nestjs/field-access), and they differ from one document to the next. Copying the metadata of the entity would publish values that contradict them.

A plain resource class, one that is not an entity, keeps `@ApiProperty` to describe its shape. The `@JsonApiResourceField` documentation is merged into the properties it describes, and wins.

## From JSDoc

With the [`@nestjs/swagger` CLI plugin](https://docs.nestjs.com/openapi/cli-plugin) and its `introspectComments` option, the JSDoc of a property documents it as well:

| JSDoc                   | Becomes               |
| ----------------------- | --------------------- |
| The summary             | `description`         |
| One `@example` tag      | `example`             |
| Several `@example` tags | The `examples` array. |
| `@deprecated`           | `deprecated`          |

```ts
/**
 * Headline shown in listings.
 *
 * @example 'Hello, world'
 */
@Column({ type: 'varchar' })
title?: string;
```

```jsonc [nest-cli.json]
{
  "compilerOptions": {
    "plugins": [
      {
        "name": "@nestjs/swagger",
        "options": { "introspectComments": true },
      },
    ],
  },
}
```

- **The plugin is required for this, and only for this.** Comments do not exist at runtime, so a build step is the only way to read them. Without the plugin everything else works, and the JSDoc is not used.
- **Which files.** It processes the ones that match its `dtoFileNameSuffix` (`.dto.ts` and `.entity.ts` by default), and the summary must land under `description` (`dtoKeyOfComment`, also the default).
- **SWC.** Load the plugin metadata with `await SwaggerModule.loadPluginMetadata(metadata)` before `SwaggerModule.createDocument`, as the plugin documentation describes. The documents read the JSDoc when the OpenAPI document is generated, not when they are built, so that order is all they need.

### Which one wins

- **`@JsonApiResourceField` wins over the JSDoc**, member by member. `example` and `examples` count as one member: a declared `example` silences every `@example` tag.
- **Nothing else comes from the plugin**: never its `type` or its `required`.
- **On a relationship a JSDoc `@example` is ignored**, not refused, since a code comment also serves the people who read the code.
