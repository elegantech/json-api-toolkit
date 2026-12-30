# AGENTS.md

Guidance for AI agents working in the Elegant JSON:API Toolkit monorepo (packages to work with the [JSON:API spec](https://jsonapi.org), eventually published under the `@elegantech` scope).

Setup, commands, conventions, tooling and the commit flow live in [CONTRIBUTING.md](./CONTRIBUTING.md): follow them. This file adds only what an agent needs on every task: where each document goes, the rules that always apply, a map of the repo and the index of design docs. It is injected whole into every session (`CLAUDE.md` is a symlink to it), so it stays short: nothing is expanded here.

## Documentation hierarchy

Each piece of content has a single home:

1. **[`CONTRIBUTING.md`](./CONTRIBUTING.md)** — source of truth for people and agents: setup, commands, lint and format, TypeScript, dependencies, commits, the compatibility matrix. Whatever also helps a person goes here.
2. **`AGENTS.md`** (this file) — the agent's working rules, the repo map and the design-doc index.
3. **`apps/docs/src/<package>/`** — the documentation site, source of truth for whoever consumes a package: its public API, its configuration, what each request answers. A change to what a package does updates its pages in the same commit, written as [Writing the documentation](apps/docs/src/contributing/writing-docs.md) says.
4. **`packages/<name>/README.md`** — the landing page of a package on npm and GitHub: what it does, how to install it, a quick start and links to the site. It repeats nothing the site explains.
5. **`packages/<name>/ARCHITECTURE.md`** — the decisions already in a package's code and the mechanics the code does not show, for whoever changes it. Born in the same commit as the code it documents.
6. **`docs/<topic>.md`** — design notes for what is not built yet or spans several packages: the shape to aim for and why. When the design lands, its decisions move to the package's `ARCHITECTURE.md`. Not the site: `docs/` is for whoever changes the toolkit.

CONTRIBUTING stays condensed but complete: the rule, a one-line why, and a link to the official docs when needed. Do not copy explanations of how third-party tools behave: they crowd out the rules and age as the tools change.

## Rules on every task

### Language

**English only** in code, comments, docs, commit messages and pull request descriptions — this repo will be public.

### No local paths or references to other projects

Nothing published — code, docs, comments, commit messages, pull request descriptions — names local paths (`/home/<user>/…`, `../<other-repo>/…`) or other repositories and projects, not even as the origin of something copied or ported. Readers of the public repo cannot follow them, and they leak names that are not ours to share. Describe the what and the why in the repo's own terms; when another system must come up, name it generically ("a consuming backend").

### Working files

What a task needs but does not go into the repo (notes, dumps, temporary output, copied reference material) goes in `.local/`, not in folders outside the project nor loose in the tree. Git, the linters and the formatters ignore it, and nothing versioned references its content ([CONTRIBUTING → Local files](./CONTRIBUTING.md#local-files)).

### Git and pull requests

- Never commit or push without the user's explicit confirmation: prepare the changes, present a summary and the proposed message, and wait for approval — every time.
- Never commit to `main` directly: every change starts on a `<type>/<topic>` branch and lands through a pull request.
- Never skip the git hooks (`--no-verify`). If commitlint or lint-staged rejects a commit, fix the message or the code.
- The path-based scope rule judges the staged files only, so `git commit --amend` sees just the newly staged ones. To redo a commit, `git reset --soft HEAD~1` and commit again with the whole change staged.
- Merge commits are the only merge method: never propose or run a squash or rebase merge on GitHub. Rebasing your own branch locally is fine.
- Force-push only to your own branches, with `--force-with-lease` and the user's prior confirmation.
- Commit messages are concise. The summary of a `fix` names the defect with a noun phrase; every other type starts with an imperative verb. The body, when needed, gives the why and what the diff does not show ([CONTRIBUTING → Commits](./CONTRIBUTING.md#commits)).
- No breaking-change markers (`!`, `BREAKING CHANGE:`) before 1.0: use the plain type and explain the behavior change in the body.

### Code

- **Never silence a linter to make an error go away.** Do not disable, downgrade or `// oxlint-disable` a rule (TypeScript, oxlint/oxc) as a shortcut — find and fix the root cause. If a rule genuinely seems wrong or two tools truly conflict, stop and ask first: explain the conflict and the options.
- **A false positive is the exception, and it is silenced where it happens**: a disable comment on that line, with the reason and a link to where the defect of the tool is tracked. Prefer the comment to the configuration, which nobody revisits when the tool is fixed.
- Before fixing a lint finding by hand, try `nub run fix:all`.
- **Keep irrelevant/shallow thoughts outside of code documentation.** If it is necessary, add it as a `TODO` code comment.
- **What a package gains carries `@since NEXT`**: an exported declaration, in its docblock, and a member added to a declaration already released. Lint checks the first and nothing checks the second ([CONTRIBUTING → Docblocks](./CONTRIBUTING.md#docblocks)).
- **Verify before finishing.** A change is not done until, from the repo root, `nub run lint`, `nub run build`, `nub run test` and `nub run test:scripts` pass. Report failures honestly. The pre-commit hook runs `oxlint --fix`, whose autofixes can change types: run `nub run build` again after committing.

### Tests

- If what you changed has specs, run the smallest relevant subset first; if it has none, add minimal coverage in the same change.
- `json-api-nestjs-typeorm` resolves its `#/` imports to `dist`, so its specs test the last build: `nub run test` from the root builds first, and running `nubx vitest` by hand needs a `nub run build` before it.

### Toolchain and dependencies

- **Use nub for everything you run.** `nub install`, `nub run <script>`, `nubx <bin>` instead of `npx`/`pnpm exec`, `nub view <pkg> <field>` for registry queries. npm/yarn are blocked (`preinstall` guard); pnpm is not used or needed: `nub.lock` keeps pnpm’s lockfile format, but nothing shells out to pnpm. Git hooks and CI run through nub too.
- **Node 26 is required for development.** If the shell's default Node differs, `nub node install` provisions the right one from `.node-version`. Published packages support older Node versions (`engines.node >=24`, run by the Node 24 legs of CI — see CONTRIBUTING.md → "Compatibility matrix"): do not assume Node-26-only APIs inside `packages/*` without checking that package's `engines`.
- **Keep the catalog lean.** The `workspaces.catalog` block in the root `package.json` holds ONLY dependencies shared by 2+ workspace packages; single-consumer dependencies are pinned in their own `package.json`. When installing or bumping, move dependencies into/out of the catalog accordingly.
- To update, `nub update -r` (without `-r` the catalog does not move), then `nub install --force` to re-resolve what stays within range: catalog entries whose specifier did not change, and transitive dependencies.
- A version published less than a day ago cannot be installed (`minimum-release-age` in `.npmrc`): the range has to admit an older one.
- An undecided build script stops `nub install` (`ERR_NUB_IGNORED_BUILDS`): approve or deny it with `nub approve-builds`, never with `--ignore-scripts` ([CONTRIBUTING → Getting started](./CONTRIBUTING.md#getting-started)).
- After changing a `package.json`, run `nub install`; `nub.lock` goes in the same commit.

### Releases

- A change to what a package ships (its `src` outside the tests, its `package.json`, its README) adds a changeset, committed with the change it describes: the type of that commit decides the section of the changelog entry. One that needs no release adds an empty changeset. Before 1.0 a breaking change is a `minor`, never a `major`.
- Never edit a package's `version` or `CHANGELOG.md`, and never version, publish or tag by hand (`changeset version`, `nub publish`, `nub run release:version`, `nub run release:publish`): the `Changesets` workflow does it when the user merges the `chore(changesets): apply changesets` pull request ([CONTRIBUTING → Versioning & publishing](./CONTRIBUTING.md#versioning--publishing)).

### Formatter split (the non-obvious part)

The pipeline order is oxlint → oxfmt → Prettier, and each formatter's scope is encoded in its config (no CLI flags or script globs): oxfmt owns everything it supports (including Markdown structure and its js/json code fences); Prettier formats the rest — shell scripts, ignore files, the sh/bash fences inside Markdown — with oxfmt's exclusive territory gated by a `requirePragma` override in `prettier.config.ts` (the repo's pragma standard is `/** @prettier */`, and none exist today on purpose).

Known gotcha: editor/stdin formatting silently skips `oxfmt.config.ts` (oxfmt won't format its own config that way) — format it via CLI: `nubx oxfmt oxfmt.config.ts`.

## Repo map

```
packages/
├── json-api-core/            # @elegantech/json-api-core: framework-agnostic types, constants and utilities, plus the filter dialect; zero dependencies
├── json-api-nestjs-typeorm/  # @elegantech/json-api-nestjs-typeorm: the server, for NestJS 11/12 + TypeORM
├── json-api-testing/         # @elegantech/json-api-testing: spec validators, matchers, a typed query builder and a supertest agent
└── @shared/tsconfigs/        # private shared TypeScript configs
apps/
└── docs/                     # the documentation site (VitePress), published to GitHub Pages; private, not released
examples/    # complete applications that consume the packages; the site embeds their files
docs/        # design notes (see the index below)
scripts/     # pre-portless.sh, pack-into.sh (tarballs to smoke-test the packages in a consumer), use-nest-version.mjs (Nest CI legs), changelog.mjs (the entries of the package changelogs and their sections), since.mjs (the `@since NEXT` of the docblocks, given its version by each release), release-comments.mjs (the comment and the `released` label a pull request and its issues get from the release that carries them), oxlint-plugin.mjs (the lint rules of this repo)
.github/     # the CI workflow (lint, build, test, the changeset check and the Node × Nest compat legs), the Changesets workflow (version pull request, publishing, release comments), the Docs workflow (builds and publishes the site) and the Nest version map of each leg
.changeset/  # the Changesets config and the changes not released yet
```

- **`examples/<name>/`** are complete applications that use the packages as a consumer does, each one a private workspace. The documentation site embeds their files, so they are compiled and linted like any other code.
- **The packages are what ships.** They support Node `>=24` (`>=24.11.0` the server) and, for the server, `@nestjs/*` 11 and 12; development runs Node 26 and Nest 12, and CI checks the rest ([CONTRIBUTING → Compatibility matrix](./CONTRIBUTING.md#compatibility-matrix)).
- **No inheritance contract.** Consumers never have to extend a toolkit class: any `@Entity()` decorated with `@JsonApiResource` works, and the CRUD bases are optional ([ARCHITECTURE → No consumer inheritance contract](packages/json-api-nestjs-typeorm/ARCHITECTURE.md#no-consumer-inheritance-contract)).

## Design-doc index

Before changing a topic, read its doc: it holds the decisions already made and the mechanics the code does not show.

- **Server architecture** — [`packages/json-api-nestjs-typeorm/ARCHITECTURE.md`](packages/json-api-nestjs-typeorm/ARCHITECTURE.md): layers kept apart for a future TypeORM split, ORM-managed columns, the three documents, the field access model, the error-reporter seam.
- **Documentation site** — [`apps/docs/src/contributing/writing-docs.md`](apps/docs/src/contributing/writing-docs.md): where each piece of documentation goes and the conventions of a page (imports and highlights of an example, install commands, containers, what a README leaves out).
- **Resource declaration** — [`docs/resource-declaration.md`](docs/resource-declaration.md): members derived from the entity vs declared one by one, requiredness per document, typed option keys, schema identity.
