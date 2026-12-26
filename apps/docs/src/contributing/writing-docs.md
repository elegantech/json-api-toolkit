# Writing the documentation

This site documents the packages for whoever uses them. This page is for whoever writes it: where each thing goes, and the conventions of a page, each one shown as it is written and as it renders.

## Where things go

Each piece of content has a single home.

| What | Where |
| --- | --- |
| How to use a package: its API, its configuration, what each request answers | `apps/docs/src/<package>/`, which is this site |
| What a package is, how to install it and a quick start | `packages/<name>/README.md`, its landing page on npm and GitHub |
| The decisions already in the code of a package | `packages/<name>/ARCHITECTURE.md` |
| A design that is not built yet | `docs/<topic>.md` |
| How to work on the repository | `CONTRIBUTING.md` |

- **A change to what a package does updates its pages in the same commit.**
- **A README does not repeat the site.** It gives the pitch, the install and a quick start, and links to the guides.
- **No changeset for the site**: it is not released with the packages.

## Run it

```sh
nub run dev
```

The site is served at `https://docs.json-api.localhost:1355`. `nub run build` builds it with the packages, and a link to a page that does not exist fails the build.

- **Pages** are the Markdown files of `apps/docs/src`, one folder per package.
- **The navigation** is in `apps/docs/.vitepress/config.ts`. A new page is added to the sidebar of its section there.

## Sections

The site has one sidebar, the same on every page, because whoever uses one package uses the three.

- **"Introduction" comes first**: what the toolkit is, and the steps to a first resource.
- **Each package is a group**, named after it: NestJS, Testing, Core. A group folds, and opens on its own while it holds the page being read.
- **A group that grows long folds its topics into groups of their own**, as NestJS does with Reading, Writing, Errors and Setup.
- **The title of a page is its label in the sidebar**, word for word. The first page of a package is its overview, and says so with its name: "NestJS overview", never a bare "Overview".
- **The top bar has three menus over that sidebar**: Guide for where to begin, Packages for the overview of each one, and Resources for what is not about using them, this page included.
- **No two pages share a label.** The steps to a first test are "Your first test", not a second "Getting started".

## Pages

- **One topic per page.** Its title names the topic: "Scoping collections", "Field access".
- **A section that is a step takes an imperative**: "Install", "Import the module". Not "Installing".
- **Code and tables first.** A reader scans before reading, so lead with the example or the table and follow with short bullets.
- **A bullet starts with what it is about, in bold**, and says one thing.
- **No emojis.**
- **Link to a page from its root, without the extension**: `[Filtering](/nestjs/filtering)`. A link to another site gets its arrow on its own.

## Examples

### A long example is a real file

An example of more than a few lines is a file of one of the applications of `examples/`, and the page embeds it:

```md
<<< ../../../../examples/platform-express/src/main.ts [main.ts]
```

- **Each application is a private workspace that uses the packages as a consumer does**: it installs them, and imports them by name. So an example is complete, and a reader can copy the whole folder.
- **It is checked as code**: compiled against the packages, linted and formatted. An import from the wrong entry point, or a signature that changed, fails `nub run lint`.
- **To show a part of a file**, mark the part with `// #region name` and `// #endregion name` and embed `file.ts#name`.
- **The formatter lays it out**, at 72 characters. It never breaks an import of one name, so that line can be longer.
- **A short example stays in the page**, written by hand.

### One file in each block

A block shows one file, or a part of one. Two files in a block read as one, and a reader cannot tell which import belongs to which.

- **Name the file in the label of the block**, not in a comment: ` ```ts [articles.service.ts] `.
- **Several files are several blocks**, each under the step that needs it.

```ts [articles.service.ts]
@Injectable()
export class ArticlesService extends CrudServiceBase<Article> {}
```

### Import what the example is about

An example imports the toolkit symbols its section introduces, with the whole entry point. Never a short form such as `/decorators`: a reader who lands on the page cannot tell what it is short for.

```ts
import {
  JsonApiResource,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

@Entity()
@JsonApiResource({ resourceType: 'articles' })
export class Article {}
```

A symbol the text only mentions gets a block with its import alone, so that it can be copied:

```ts
import { scopeWhere } from '@elegantech/json-api-nestjs-typeorm/query';
```

### Write it on several lines

An example is laid out by hand, and no line of it is longer than 72 characters. The column shows about that much on a laptop before the block scrolls, and what scrolls away is usually the end of an import, which is the part a reader came for.

- **An import that does not fit goes one name per line**, even when it has a single name.
- **An object or an array with something inside it goes one member per line**, as the imports of a module do.
- **A signature that does not fit goes one parameter per line.**
- **A comment goes on a line of its own**, above what it explains, when the two together do not fit.

```ts
import {
  JsonApiResourceField,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

@Module({
  imports: [
    JsonApiModule,
    // TypeOrmModule.forRoot(...),
  ],
})
export class AppModule {}
```

::: info

The formatters leave the code blocks of the site alone (`embeddedLanguageFormatting: 'off'` in `oxfmt.config.ts`, mirrored in `prettier.config.ts`). Their width is 120, so they would join these lines again. They still format the rest of the page.

:::

### Highlight the lines the example is about

A trailing comment marks its line. It is neither rendered nor copied.

````text
```ts
@Entity()
@JsonApiResource({ resourceType: 'articles' }) // [!code highlight]
export class Article {}
```
````

```ts
@Entity()
@JsonApiResource({ resourceType: 'articles' }) // [!code highlight]
export class Article {}
```

For several lines, write `// [!code highlight:3]` on a line of its own above them. The number is how many lines it covers. These three are marked that way:

```ts
export class StaffService extends CrudServiceBase<User> {
  // [!code highlight:3]
  protected override collectionScope(): FindOptionsWhere<User> {
    return { kind: 'staff' };
  }
}
```

::: warning

Use the comment, not line numbers in the fence (`ts{2}`). The comment follows its line when the example changes, and a number goes on pointing at whatever took its place.

:::

### Install commands

An install command goes in a `code-group`, with one tab for each package manager.

- **The tabs are nub, pnpm, npm, yarn and bun**, in that order. One `yarn` tab serves Yarn Classic and Yarn 2 and later, which take the same command.
- **The verb is `add`** in all of them.
- **Several packages go one per line**: the first on the line of the command, the others under it, with a `\` at the end of each line but the last. A package the others depend on goes first.
- **No `@latest`**: without a tag, every one of them installs the latest version.

````md
::: code-group

```sh [nub]
nub add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [pnpm]
pnpm add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

:::
````

::: code-group

```sh [nub]
nub add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [pnpm]
pnpm add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [npm]
npm add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [yarn]
yarn add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

```sh [bun]
bun add @elegantech/json-api-core \
  @elegantech/json-api-nestjs-typeorm
```

:::

The logo of each tab comes from its label, and the tab a reader picks is kept across pages and visits for every group with the same labels. So the labels are spelled the same everywhere.

## Containers

Leave a blank line after the opening `:::` of a container and before the closing one. The formatters join the lines of a paragraph, so a container written without them ends up on one line and stops being one.

```md
::: warning

A hidden field stays filterable and sortable.

:::
```

::: warning

A hidden field stays filterable and sortable.

:::

| Container        | Use it for                                                          |
| ---------------- | ------------------------------------------------------------------- |
| `::: warning`    | What breaks, or leaks, when it is missed.                           |
| `::: tip`        | A shortcut or a reason that helps, and that the page works without. |
| `::: info`       | A note about scope: what something is not, or where it comes from.  |
| `::: details`    | What few readers need, folded.                                      |
| `::: code-group` | The same step in several tools.                                     |

## Tables

A table is for a reference a reader looks things up in: options, status codes, entry points. Keep a cell to a phrase, and move a longer explanation under the table.

A cell wraps, and it cuts code in the middle. So a list of long code, such as routes with their decorators, goes in a `text` block with its columns aligned, which never wraps.

## Known issues

A problem a reader can hit and this toolkit cannot fix on its own goes in the "Known issues" page of its package, under where it comes from.

- **What you see**: the symptom, in the words of whoever meets it.
- **Why**: the cause, with the smallest example that shows it.
- **What to do**: the way around it, as configuration or code to copy.
- **A link to where it is tracked**: the issue of the other project, or ours.

## In a README

A README is the landing page of a package on npm and on GitHub, and both render plain Markdown.

- **It says what the site does not have to repeat**: what the package is, how to install it and a quick start. No list of guides and no "related packages": a link to the site is enough, and a list has to be kept in step with it.
- **It says what a package offers, not where each thing is imported from.** The entry points are in the site.
- **A list, not a table**, wherever the rows are sentences. A table of sentences is hard to read on npm.
- **None of the syntax of this page**: no containers, no tabs and no highlight markers, which would show as text.
- **Its examples follow the same layout**: several lines, 72 characters, one file in each block. The name of the file goes in a comment on the first line.
- **One install command**, and links to the site as whole URLs.
- **The badges come first**: the documentation, the version on npm, the checks.
