# Known issues

Problems this package cannot fix on its own, with what is seen, why it happens and how to get around it.

## From other tools

### oxlint turns an injected class into a type-only import

**What you see.** After `oxlint --fix` runs on a controller or a service, the application fails when it starts: Nest cannot resolve one of the dependencies of the class. With a query class of your own, nothing fails: the query is validated against `JsonApiQueryParamsDto`, and the validators your class added are not applied.

**Why.** The rule `typescript/consistent-type-imports` sees a class that is only used as the type of a parameter, and rewrites its import:

```ts
import { ArticlesService } from './articles.service.js'; // [!code --]
import type { ArticlesService } from './articles.service.js'; // [!code ++]

@JsonApiController('articles')
export class ArticlesController extends CrudControllerBase<Article> {
  constructor(service: ArticlesService) {
    super(service);
  }
}
```

With `emitDecoratorMetadata`, that type is a value at run time: TypeScript writes it next to the class so that Nest knows what to inject, and so that a pipe knows which class to validate. A type-only import erases it. The rule of typescript-eslint leaves such an import alone, and the one of oxlint does not yet: [oxc-project/oxc#13609](https://github.com/oxc-project/oxc/issues/13609), with a fix in [#28813](https://github.com/oxc-project/oxc/pull/28813).

**What to do.** Turn the rule off for the files that declare injected classes and handlers, until oxlint ships the fix:

```jsonc [.oxlintrc.json]
{
  "overrides": [
    {
      "files": ["src/**/*.controller.ts", "src/**/*.service.ts"],
      "rules": { "typescript/consistent-type-imports": "off" },
    },
  ],
}
```

Or name what is injected, which does not depend on the import:

```ts
constructor(@Inject(ArticlesService) service: ArticlesService) {
  super(service);
}
```
