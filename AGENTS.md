# AGENTS.md

Guidance for AI agents working in the Elegant JSON:API Toolkit monorepo (packages to work with the [JSON:API spec](https://jsonapi.org), eventually published under the `@elegantech` scope).

## Read this first

**All code conventions, project layout, setup, and commands live in [CONTRIBUTING.md](./CONTRIBUTING.md). Follow them.** This file only adds the operational rules specific to agents.

## Operational rules

- **Use nub for everything you run.** `nub install`, `nub run <script>`, `nubx <bin>` instead of `npx`/`pnpm exec`, `nub view <pkg> <field>` for registry queries. npm/yarn are blocked (`preinstall` guard); pnpm is not used or needed: `nub.lock` keeps pnpm’s lockfile format, but nothing shells out to pnpm. Git hooks and CI run through nub too.
- **Node 26 is required for development.** If the shell's default Node differs, `nub node install` provisions the right one from `.node-version`. Published packages support older Node versions (`engines.node >=24`, run by the Node 24 legs of CI — see CONTRIBUTING.md → "Compatibility matrix"): do not assume Node-26-only APIs inside `packages/*` without checking that package's `engines`.
- **English only** in code, comments, docs, and commit messages — this repo will be public.
- **Conventional Commits**, enforced by `commitlint` on the `commit-msg` hook.
- **Verify before finishing.** A change is not done until, from the repo root, `nub run lint`, `nub run build` and `nub run test` pass. Report failures honestly.
- **Never silence a linter to make an error go away.** Do not disable, downgrade or `// eslint-disable` a rule (TypeScript, ESLint, oxlint/oxc) as a shortcut — find and fix the root cause. If a rule genuinely seems wrong or two tools truly conflict, stop and ask first: explain the conflict and the options.
- **Keep the catalog lean.** The `workspaces.catalog` block in the root `package.json` holds ONLY dependencies shared by 2+ workspace packages; single-consumer dependencies are pinned in their own `package.json`. When installing or bumping, move dependencies into/out of the catalog accordingly.
- **Keep private references out of the shipped code.** Do not put references to private files/projects/references not publicly available.
- **Keep irrelevant/shallow thoughts outside of code documentation.** If it is necessary, add it as a `TODO` code comment.

## Formatter split (the non-obvious part)

The pipeline order is oxlint → ESLint → oxfmt → Prettier, and each formatter's scope is encoded in its config (no CLI flags or script globs): oxfmt owns everything it supports (including Markdown structure and its js/json code fences); Prettier formats the rest — shell scripts, ignore files, the sh/bash fences inside Markdown — with oxfmt's exclusive territory gated by a `requirePragma` override in `prettier.config.ts` (the repo's pragma standard is `/** @prettier */`, and none exist today on purpose).

Known gotcha: editor/stdin formatting silently skips `oxfmt.config.ts` (oxfmt won't format its own config that way) — format it via CLI: `nubx oxfmt oxfmt.config.ts`.

## Portless (local dev URLs)

Apps are served through [portless](https://www.npmjs.com/package/portless) (a pinned devDependency): each app's `dev` script is `portless` plus a `"portless"` key in its `package.json`. Root `nub run dev` starts the proxy on port `1355` via `scripts/pre-portless.sh`, then `turbo run dev`; `PORTLESS=0 nub run dev` bypasses it.

## Quick map

| Need to…                         | Look at                                               |
| -------------------------------- | ----------------------------------------------------- |
| Add a package                    | CONTRIBUTING.md → "Adding a package"                  |
| Change shared TS config          | `packages/@shared/tsconfigs/` (TS 7 via `catalog:`)   |
| Understand lint/format scopes    | `prettier.config.ts`, `oxfmt.config.ts`, CONTRIBUTING |
| Change task pipelines / caching  | `turbo.json` (package tasks over root tasks)          |
| Change git hooks / staged checks | `.husky/`, `lint-staged.config.mjs`                   |
