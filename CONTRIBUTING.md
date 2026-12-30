# Contributing

## Prerequisites

- **[Nub](https://nubjs.com/)** (required) — the contributor toolchain for this repo. One binary that augments Node: provisions the right Node version (`nub node install`, reads `.node-version`), installs dependencies (`nub install`, against `nub.lock`), runs scripts (`nub run <script>`) and executes bins (`nubx <bin>`). Everything internal — git hooks, script chains, CI (`nubjs/setup-nub`) — runs through nub. Install: `curl -fsSL https://nubjs.com/install.sh | bash`.
- **Node.js `>= 26`** — the exact release is pinned in `.node-version` (`nub node pin <version>` moves it), so local and CI run the same one; `nub node install` provisions it automatically. nub only provisions Node for the processes it runs, not for your shell, so `.nvmrc` is a symlink to `.node-version`: nvm and the IDEs that call the shell's `node` follow the same pin. This is a **development** requirement only: published packages declare their own Node support range, and so does the root `engines` (see below).
- **[portless](https://www.npmjs.com/package/portless)** — named `https://*.localhost` URLs for dev servers. A pinned devDependency, installed with the repo deps: nothing to set up globally.

The project declares nub as its package manager (`packageManager` pins the exact release and `devEngines.packageManager` the accepted range; `nub pm pin <version>` moves both, and CI runs the nub that `packageManager` pins), so the workspace globs and the dependency catalogs live in the root `package.json` under `workspaces`, and the lockfile is `nub.lock` — still pnpm's v9 format, just under nub's name. Running pnpm directly here is refused by design (`ERR_PNPM_OTHER_PM_EXPECTED`); `nub pm use pnpm` reverses the switch completely if it ever needs to. (This only applies to working on this repo: to simply **use** the published packages in your own project, any package manager works — npm, pnpm, yarn, bun.)

## Getting started

```bash
nub install
```

`prepare` installs the [Husky](https://typicode.github.io/husky/) git hooks. One of them, `post-merge`, installs the dependencies a `git pull` brings; after switching to a branch with other dependencies, run `nub install` yourself.

If the install fails with `ERR_NUB_IGNORED_BUILDS`, a dependency ships a build script nobody has decided on: since nub 0.10 that stops the install instead of printing a warning ([Unapproved build scripts](https://nubjs.com/docs/install#unapproved-build-scripts)). Review what the script runs, then approve it with `nub approve-builds <pkg>` or deny it with `nub approve-builds '!<pkg>'`; the decision is recorded in `allowScripts` in the root `package.json` and is committed with the dependency. Do not work around it with `strictDepBuilds=false`, which brings the warning back and leaves scripts undecided, nor with `--ignore-scripts`, which also skips `prepare`.

## Repository layout

| Path                         | Purpose                                                                |
| ---------------------------- | ---------------------------------------------------------------------- |
| `apps/*`                     | Runnable applications (dev servers, demos, playgrounds)                |
| `apps/docs`                  | The documentation site (see [Documentation site](#documentation-site)) |
| `examples/*`                 | Complete applications that consume the packages, embedded by the site  |
| `packages/*`                 | Libraries (eventually published under the `@elegantech` scope)         |
| `packages/@shared/*`         | Private internal packages — never published                            |
| `packages/@shared/tsconfigs` | Shared TypeScript configs (see its README)                             |

## Local files

`.local/` holds what helps the work but does not belong in the repo: reference material, dumps, notes, temporary output. That way none of it ends up in folders outside the project or loose in the tree.

- Git ignores it whole.
- The linters and formatters leave it alone, also when an editor hands them the path of an open file: whatever is copied there stays as it is.
- It belongs to each machine. Nothing versioned (code, docs, scripts) references its content: what someone else needs to work goes in the repo.

## Everyday scripts

| Script                 | What it does                                        |
| ---------------------- | --------------------------------------------------- |
| `nub run dev`          | Start the portless proxy, then `turbo run dev`      |
| `nub run dev:lan`      | Same, exposing `*.local` URLs over mDNS to your LAN |
| `nub run build`        | `turbo run build`                                   |
| `nub run test`         | `turbo run test`: the suite of each package         |
| `nub run test:scripts` | The specs of `scripts/`, on the test runner of Node |
| `nub run lint`         | Code, types, and format check                       |
| `nub run lint:code`    | `oxlint`                                            |
| `nub run lint:types`   | `turbo run lint:types` (`tsc --noEmit` per package) |
| `nub run lint:format`  | `oxfmt --check && prettier --check .`               |
| `nub run fix:all`      | Autofix code issues, then format                    |

## Lint & format pipeline

The pipeline is **oxlint → oxfmt → Prettier**, in that order (lint first, format last):

- **oxlint** (`oxlint.config.ts`) is the only linter: built-in rules plus type-aware rules via `oxlint-tsgolint`.
- **JS plugins** run inside oxlint, for the rules of style it has no equivalent for: `@stylistic/eslint-plugin`, and `scripts/oxlint-plugin.mjs` for our own. They are [in alpha](https://oxc.rs/docs/guide/usage/linter/js-plugins.html) and an oxlint update can break them, so prefer a built-in rule and move to it when one appears.
- **oxfmt** (`oxfmt.config.ts`) formats everything it supports (JS/TS/JSON/CSS/MD/YAML), including import sorting and the js/json code blocks inside Markdown.
- **Prettier** (`prettier.config.ts`) covers everything it has a parser for (core + plugins such as `prettier-plugin-sh`) that oxfmt doesn't own: oxfmt's extensions are gated in the config, and shared territory is whitelisted back explicitly — currently Markdown, where oxfmt owns the structure and js/json fences while Prettier formats the sh/bash fences that oxfmt leaves verbatim.

The scope/ignore model needs **no CLI flags** — manual and editor runs behave exactly like the scripts:

- `.gitignore` (root + nested): the baseline both formatters respect.
- `.prettierignore`: **shared** formatter exclusions — both oxfmt and Prettier auto-read it (generated Husky internals, the lockfile).
- Oxfmt-only exclusions: `ignorePatterns` in `oxfmt.config.ts`.
- Prettier-only exclusions and the territory split: `requirePragma` overrides in `prettier.config.ts` — oxfmt's extensions are gated, and only the declared overlap is re-allowed (currently Markdown).

Pre-commit, `lint-staged` runs the same pipeline over staged files (see `lint-staged.config.mjs`).

## TypeScript

- **TypeScript 7** (native compiler) everywhere, via the workspace catalog: use `"typescript": "catalog:"`.
- New packages extend the shared configs from `@shared/tsconfigs` (add it as a `workspace:*` devDependency). Packages that need legacy decorator metadata (NestJS/TypeORM) extend `nest-library.json` instead of `library.json`.
- Packages use a **two-tsconfig pattern** because test specs live co-located in `src/`: `tsconfig.json` covers the whole program (editor, `lint:types`, oxlint's type-aware rules), while `tsconfig.build.json` emits to `dist` excluding specs:

```jsonc
// packages/<name>/tsconfig.json — no emit concerns; includes specs and configs
{
  "extends": "@shared/tsconfigs/library.json",
  "include": ["src", "vitest.config.ts"],
}
```

```jsonc
// packages/<name>/tsconfig.build.json — what `build` runs (tsc -p tsconfig.build.json)
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "outDir": "dist", "rootDir": "src" },
  "include": ["src"],
  "exclude": ["src/**/*.spec.ts"],
}
```

## Docblocks

What a package exports states the version that added it, so a declaration read in an editor shows whether the installed version has it.

- **Every exported declaration of `packages/*/src` carries [`@since`](https://jsdoc.app/tags-since)** with the version of its package that added it, or `@internal` when no entry point of the package exports it. The lint rule `toolkit/since-tag` checks it; specs and `test-support` are exempt.
- **A change writes `@since NEXT`.** The version that will carry it is unknown until Changesets writes the version pull request, where `scripts/since.mjs` replaces the placeholder with the new version of the package.
- **A member takes its own `@since` only when it arrives after its declaration**: a property added to an interface, a method added to a class, a key added to a constant. One without the tag is as old as what declares it.
- **A later `@since` with a description records an addition that has no docblock of its own**, such as a parameter of a function. It is not a changelog: a fix, and whatever else leaves what a caller writes and reads as it was, stays in `CHANGELOG.md`. The ones that describe a `0.x` version are deleted when 1.0 is released.

```ts
/**
 * Builds the query string of a request.
 *
 * @since 0.3.0
 * @since NEXT Accepts the `encode` parameter.
 */
export function toQueryString(query: IQuery, encode = true): string;
```

## Adding a package

1. Create `packages/<name>/package.json` with `"name": "@elegantech/<name>"`, `"type": "module"`, and the standard scripts (`build`, `test`, `lint:types` at minimum) so [Turborepo](https://turborepo.dev/) picks them up.
2. Deps shared by more than one workspace package belong in `workspaces.catalog` in the root `package.json`; single-consumer deps are pinned in the package itself.
3. Task logic lives in packages; the root `package.json` only delegates via `turbo run <task>`.
4. A package meant for npm also declares `license`, `repository` (with its `directory`) and `publishConfig.access`, and carries its own copy of `LICENSE`: a tarball takes that file from the package directory, not from the root.

## Dev servers (portless)

An app hands portless its name and its dev command in the `dev` script, which is what turbo runs:

```jsonc
{
  "scripts": {
    "dev": "portless <app>.json-api <real dev command>",
  },
}
```

Give it the command itself, not the name of another script (the `"portless": { "script": … }` config): portless runs a script through the package manager it detects, and it knows neither nub nor `nub.lock`. It then takes whatever lockfile it finds above the repo, or npm, and the server does not start.

`nub run dev` (root) first runs `scripts/pre-portless.sh`, which starts the proxy on port `1355` (no sudo) — or in LAN mode with `PORTLESS_LAN=1`. The proxy is shared by every project on the machine, so the script restarts one that an older Portless started: it can miss the routes of newer clients. Bypass everything with `PORTLESS=0 nub run dev`.

## Documentation site

`apps/docs` documents the packages for whoever consumes them. It is built with [VitePress](https://vitepress.dev), and the `Docs` workflow publishes it to GitHub Pages on every push to `main` that changes it or the `examples/` it embeds.

- **`nub run dev` serves it** at `https://docs.json-api.localhost:1355`, and `nub run build` builds it with the packages. A link to a page that does not exist fails the build.
- **Where each piece of documentation goes and how a page is written** is in [Writing the documentation](https://elegantech.github.io/json-api-toolkit/contributing/writing-docs), a page of the site itself, so that each convention is shown as it renders ([source](./apps/docs/src/contributing/writing-docs.md)). It covers what goes in an example (one file, its imports, its layout, its highlights), install commands, containers and what a README leaves out.
- **The examples of the site are laid out by hand**, on several lines and within 72 characters. The formatters leave its code blocks alone, an override in `oxfmt.config.ts` that `prettier.config.ts` mirrors, because their width would join those lines again.
- **VitePress is pinned to an exact 2.0 alpha.** Alphas do not follow semver, so each update is a change of its own.
- **No changeset**: the site is not released with the packages.

## Commits

This repo follows [Conventional Commits](https://www.conventionalcommits.org/), enforced by commitlint (`commit-msg` hook). Write commits — and everything else in this repo — **in English**.

The header is `<type>(<scope>): <summary>`, 72 characters at most. The summary has to read on its own, in a changelog and in `git log --oneline`:

- **It stands alone in a list of changes.** When the detail does not fit meaningfully, the summary generalizes and the body gives the detail.
- **It completes "If applied, this commit will …"** ([the imperative test](https://cbea.ms/git-commit/#imperative)): every type but `fix` starts with an imperative verb.
- **A `fix` names the defect with a noun phrase**, because the type already supplies the verb: what was failing, as seen by whoever hit it, in words that cannot be taken for the new behavior. It never names the solution nor narrates in the past tense; how it is fixed goes in the body.
- **Headline style:** no articles that add nothing.

- ✅ `fix(nestjs-typeorm): wrong status for a method under a global prefix`
- ❌ `fix(nestjs-typeorm): 404 instead of 405 under a global prefix` (could be the new behavior; commitlint refuses a number at the start)
- ❌ `fix(nestjs-typeorm): read the global prefix in the 405 check` (names the solution)
- ❌ `fix(nestjs-typeorm): 405 was answered as 404 under a global prefix` (narrates in the past)

The body is optional and concise: it gives the why and what the diff does not show, without listing the changes. The detail goes in the docs and in the pull request description.

Scopes are restricted to a fixed list (see `commitlint.config.ts`): one short scope per package directory — `core` (`packages/json-api-core`), `nestjs-typeorm` (`packages/json-api-nestjs-typeorm`), `testing` (`packages/json-api-testing`), `tsconfigs` — then `docs` (`apps/docs`), `examples` (`examples/`), `readme` (the `README.md` of the repository) and `contributing` (this file), plus the cross-cutting `agents`, `deps` and `workspace`. When every staged file lives under a single package, its scope is **required**; commits spanning several directories may use any listed scope or none. Add new packages/apps to the map in `commitlint.config.ts`.

**`docs` documents a package, and `chore` is what changes neither a package nor what documents one.** That decides the type of every change to the documentation:

- **`docs(<package>)` documents something of that package**: its pages of the site, its README, its JSDoc. The pages a package has in `apps/docs` count as the package's, so a commit that only touches them takes its scope: `docs(core): explain the or groups`.
- **`chore(docs)` changes the site as a structure**: adding it, its navigation, its theme, a round of broken links. So does a page that belongs to no package.
- **`chore(readme)` changes the README of the repository**, which is no package's.
- **`chore(contributing)` changes this file**, which is no package's either.
- **`docs(docs)`, `docs(readme)` and `docs(contributing)` do not exist**: commitlint refuses the type `docs` under those three scopes.
- **A defect in what a package ships is a `fix`**, also when it is in its documentation: `fix(core): invalid link in the README`.

Tool scopes are each tied to the commit types that fit the tool (see `TOOL_SCOPE_TYPES` in `commitlint.config.ts`): the lint/format tools (`oxlint`, `oxfmt`, `prettier`, `commitlint`, `lint-staged`) go with `chore:`/`style:`, `turbo` goes with `build:`, and `changesets`/`husky`/`portless` with `chore:`. These commits are not part of package releases; they feed the general development changelog.

```
feat(core): support sparse fieldset types
fix(nestjs-typeorm): crash on null relationships in included resources
docs(testing): document pagination matchers
chore(docs): fix invalid links
chore: initialize monorepo tooling
```

The git hooks run through `nubx` (nub required): `pre-commit` runs `lint-staged` (oxlint → oxfmt → prettier over staged files) and `commit-msg` runs commitlint.

## Issues & pull requests

**A pull request that changes a package should start from an open issue.** Issues are where people look first when something fails, to see whether it is already reported and whether someone is working on it: what is described there is easy to find, and nobody does the same work twice.

- **Look for the issue before starting.** If it exists, comment there that you are working on it. If it does not, open it with the template that fits, describing what is wrong, missing or superfluous.
- **Any other change may start from one too**, and should when it needs detail that is better laid out apart from the solution, such as a defect of a dependency. Tooling, CI, documentation and these conventions usually go straight to the pull request.
- **Close the issue from the pull request with a [closing keyword](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue)** on a line of its own: `Closes #123`.
- **The description may then leave the problem to the issue**, and be shorter for it. Without an issue, the description carries the whole why.
- **A commit message still stands on its own**: a commit travels without the issue and without the description.
- **A pull request may close several issues**, each on its own line, when it stays small or fixes another one as a side effect. One issue per pull request remains the better shape.

**A pull request should state what merging it changes**, in its title and in its description: the first is all a list of pull requests shows, and the second is what a reviewer and whoever upgrades read.

- **Start the title with an imperative verb**, with no type or scope in front: `Add cursor pagination helpers`. Like the summary of a commit, it completes "If applied, this pull request will …".
- **Mark in the title a pull request that fixes a defect**: start it with `Fix` and name the defect, as the summary of its commit does, such as `Fix the empty response to a fetch that finds no resource`. One that only states the new behavior, such as `Answer 200 with null data to a fetch that finds no resource`, reads as a feature, and next to that commit as the opposite change.
- **Describe in the pull request's own words what changes once it is merged**, also when an issue already does. The issue is not the pull request's to keep: whoever opened it can change it afterwards, so the description leans on it for the problem and for nothing else.
- **Explain what the change means for those who already use the packages**: what a client of the API or the backend that installs them has to change when something that worked stops working, and what it may change when there is now a better way to do something. The first matters most before 1.0, when a breaking change ships in a `minor`; the second holds for every release. The changeset carries the same note to the changelog ([Versioning & publishing](#versioning--publishing)).
- **Mention where the change departs from the issue**: from the solution it proposed, or from what it asked for.

**Label what a change asks of those who already use the packages.** Before 1.0 a breaking change ships in a `minor`, so the version does not tell it apart: these two labels do, and they are what to filter by before an upgrade.

- **`affects:backend`**: the backend that installs the packages has to change code or configuration to keep working, because an option, a decorator or a type is renamed, removed or behaves differently.
- **`affects:clients`**: a client of the API can receive a different document or status code, or has to send a different request. Deploying the backend does not fix a client that is already released, so check these with whoever maintains the clients.

The pull request carries the label and so does every issue it closes, even when the effect comes from the solution and not from what the issue asked for, so that issues filter like pull requests. An issue that is still open takes it as soon as the effect is known. Neither label applies when nothing that worked changes: a new feature that is opt-in, or a failure that becomes the right response.

## Compatibility matrix

The published packages promise more than development runs: Node 24 in `engines` while it happens on the Node pinned in `.node-version`, and Nest 11 as a peer of `@elegantech/json-api-nestjs-typeorm` while it happens on 12 alone. A second CI job, `compat`, runs the build and the suite on other pairs (`node-${node}-nest-${nest}`), so both ranges are checked rather than assumed. The specs of `scripts/` are not part of that suite: they test the tooling of the repository, which runs on the pinned Node alone, so the `ci` job is the only one that runs them. The pair development uses is missing — the main `ci` job already covers it as shipped.

- **One leg runs the lowest versions** the server package declares, exact: its `engines.node` and the start of its Nest 11 peer ranges. Raising one of them, or using an API that needs it, means moving that leg in the same change.
- **The others run what a new application gets**: the newest release of their Node major, with the newest Nest 11 or the Nest 12 of `nub.lock`. Supporting another major means adding a leg.

The start of the Nest 12 ranges has no leg: 12.0.2 is the first release that passed the suite, on Express, when the range was set.

Each leg keeps its own turbo cache, keyed on its Node and Nest versions. turbo hashes the exact Node release and the lockfile, so a leg replays only results produced on the same stack.

### Nest

Nest 12 is what `nub.lock` ships, so its leg installs against the frozen lockfile. The other majors install the versions committed in `.github/nest-matrix/<version>.json` with `--fix-lockfile`: nub keeps every version the lockfile pins and re-resolves only Nest and what it brings, so a leg differs from the shipped tree in Nest alone.

The map is a file rather than the matrix value interpolated into each package name because **`@nestjs/mapped-types` does not follow the Nest major**: its Nest 11 line is `2.x`. Supporting a new major also means adding its JSON file. A devDependency a leg cannot install maps to `null` there, and the leg drops it: `@nestjs/platform-node` exists from Nest 12.3 on, so the 11 legs go without it.

The HTTP specs run once per supported adapter, `HTTP_ADAPTERS` in `src/test-support/http-adapters.ts`. `adapterUnavailable()` skips the `@nestjs/platform-node` runs where it is not installed, and `createHttpApplication()` loads that adapter only when asked, so the specs still load without it.

Tests of a capability only a newer Nest offers are gated with `nestOlderThan(major)` from `src/test-support/nest-version.ts` (`describe.skipIf` / `it.skipIf`), which also makes that surface explicit. The gate is version-based on purpose: a capability probe would quietly skip on a supported version where the capability broke.

To reproduce a Nest leg locally, `node scripts/use-nest-version.mjs 11 && nub install --fix-lockfile`. That edits `package.json` and rewrites `nub.lock`, so when done restore both with `git checkout` and run `nub ci`, which reinstalls from scratch: after a plain `nub install`, specs with nothing wrong can fail. In CI the edit lives and dies in the runner.

### Node

nub runs the project's pin whatever Node is on `PATH`, so each leg passes its version to `nubjs/setup-nub` as `node-version`. The action provisions that Node and exports its path as `NODE_EXECUTABLE`, which nub puts ahead of `.node-version` for the rest of the job.

turbo hides from its tasks the variables `turbo.json` does not declare, so `NODE_EXECUTABLE` is listed in its `globalEnv`. **Without that entry the tasks run on the pinned Node and the leg still passes**, without having tested its own. turbo also hashes the variable, and the path carries the exact release, so a leg never replays what another Node produced.

The root `engines.node` is the widest range the packages declare, not the development Node, which the pin already carries. `engine-strict` checks it on every install, the legs' included: a dependency that needs a newer Node than the leg's fails the install there.

To reproduce a Node leg locally, `nub node pin 24`, then `nub run build` and `nub run test`. That edits `.node-version`, which turbo hashes too, so restore it with `git checkout` when done.

## Conformance suite

`packages/json-api-nestjs-typeorm/src/conformance/` checks the server over HTTP against [JSON:API 1.1](https://jsonapi.org/format/1.1/): every MUST and SHOULD that applies to it, on each supported adapter. Each block is named after the section of the specification it checks.

- **A rule the server does not meet yet is marked with `it.fails`**, and the title of the test names the issue that tracks it. The fix removes the marker in the same change: Vitest fails a marked test that passes, so none is left behind.
- **Run a test without the marker before adding it.** `it.fails` accepts any error, including a mistake in the test itself.
- **The database is a real PostgreSQL in memory** ([PGlite](https://pglite.dev/)), reached through the `pg` driver, so there is nothing to install or start. Any other spec that needs one can use `createTestDatabase()`, in `src/test-support/pglite-data-source.ts`.

## Versioning & publishing

Versions, changelogs and releases are managed with [Changesets](https://changesets.dev). The `@elegantech/*` packages are [linked](https://changesets.dev/guide/linked-packages): each one is released only when it changes, and a package that is released takes the highest version in the group, so equal numbers were released together.

**Changesets.** A pull request that changes what a package ships — its `src` outside the tests, its `package.json` or its README — includes a changeset: a file in `.changeset/` that names the affected packages, the bump of each and a summary written for whoever reads the changelog. `nubx changeset` writes it interactively; writing the file by hand is the same thing.

```md
---
'@elegantech/json-api-core': minor
---

Add cursor pagination helpers.
```

- A change that needs no release (a dev dependency, a refactor with no visible effect) takes an empty changeset: `nubx changeset --empty`.
- Before 1.0 a breaking change is a `minor`, and nothing is a `major`: that bump would release `1.0.0`.
- The `changeset` CI job fails a pull request that changes a package without one.

**Migration notes.** The changeset of a change that breaks something that worked also describes what becomes of those who relied on it: who they are, what they sent or got before, and what they get or have to do after the upgrade. Before 1.0 that change ships in a `minor`, so the note is all that warns of it. A change that breaks nothing and brings a better way to do something describes that way as well, for whoever wants to move to it. Write the note as sentences that continue the summary and name who is affected, not as steps under a label.

```md
---
'@elegantech/json-api-nestjs-typeorm': minor
---

Limit an `include` path to three relationships. A client that asked for a longer one, such as `a.b.c.d`, now gets a `400`, and has to ask for what lies beyond the third in another request.
```

**Changelogs.** The summary becomes an entry of the package's changelog, with a link to the commit that added the changeset, under a section taken from the type of that commit: `feat` goes to Features, `fix` to Bug Fixes, `perf` to Performance Improvements, `revert` to Reverts, `refactor` to Code Refactoring, `build` to Build System, `docs` to Documentation and any other type to Other Changes. So commit the changeset together with the change it describes. When the type of that commit does not fit, start the summary with the right one (`fix: …`): it wins, and it is left out of the entry. A `major` bump always goes to Breaking Changes. `scripts/changelog.mjs` does both halves: it writes the entries for Changesets and, right after `changeset version`, groups them into those sections (`nub run release:version` runs the two, and then resolves the `@since NEXT` of the [docblocks](#docblocks)).

**Releases.** On every push to `main` the `Changesets` workflow does one of two things. While changesets are pending, it opens or updates the pull request `chore(changesets): apply changesets`, which applies them: it bumps the versions, writes each `CHANGELOG.md`, gives each `@since NEXT` its version and deletes the changeset files. Once that pull request is merged, it publishes the versions npm does not have yet, tags them (`<package>@<version>`) and creates their GitHub releases. So merging that pull request is what releases: never edit a `version` or a `CHANGELOG.md` by hand.

**Release comments.** After publishing, the workflow comments on the pull request of every change in those releases, and on the issues that pull request closes, with a link to each release that carries it and to that version on npm, and gives them the `released` label. `scripts/release-comments.mjs` finds them from the commit each changelog entry links to, so a change without a changeset gets no comment. If the step fails half way, run the script by hand with the packages that were published: it skips whatever already has its comment, and `--dry-run` lists the comments without writing anything.

```sh
GH_TOKEN=$(gh auth token) node scripts/release-comments.mjs '[{"name":"@elegantech/json-api-core","version":"1.2.3"}]' --dry-run
```

**Credentials.** The workflow stores no token for npm: each package names it as a trusted publisher on npm, so a package added to the workspace needs a first release published by hand and its own trusted publisher before the workflow can release it. On GitHub it writes the pull request, the tags, the releases and the release comments as a GitHub App installed on the repository with write access to contents, pull requests and issues, whose client ID is in the `RELEASE_APP_CLIENT_ID` variable and whose private key is in the `RELEASE_APP_PRIVATE_KEY` secret: GitHub holds back the workflows of a pull request opened with the workflow's own token, and the checks of the version pull request would wait for a manual approval.

**nub.** Changesets does not support nub yet, which explains two pieces:

- `lerna.json` exists only so that Changesets finds the workspace packages; nothing else reads it. Its globs mirror `workspaces.packages` in the root `package.json`.
- Publishing goes through `nub run release:publish` (`nub publish -r`, then `changeset git-tag`), never `changeset publish`: that one packs with npm, which ships the `workspace:` and `catalog:` specifiers unresolved.

The **Node support range of published packages** is `>=24`, and `>=24.11.0` for `@elegantech/json-api-nestjs-typeorm`, because TypeORM requires it: each package declares it in its own `engines`, and the Node 24 legs of the `compat` CI job run the suite on it (see "Compatibility matrix"). Node 26 is only what we develop on, and the static checks still follow it: the shared tsconfigs (`target`/`lib`, currently `ESNext`), `@types/node` (currently `26`) and oxlint's `settings.node.version` (currently `>=26`) must be revisited to match the lowest supported Node. Until then, a Node-26-only API in `packages/*` only surfaces when the suite exercises it on those legs.
