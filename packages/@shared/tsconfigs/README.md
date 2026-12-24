# `@shared/tsconfigs`

Shared TypeScript presets for this workspace. **Private** — never published; consumed only through `workspace:*`.

## Presets

- **`base.json`** — the strict compiler baseline: `target`/`lib` ESNext (+ `ESNext.Temporal`), `module`/ `moduleResolution` NodeNext, full strictness (`strict`, `exactOptionalPropertyTypes`, `noImplicitOverride`, …), `isolatedModules`, `skipLibCheck`. Never `incremental`: turbo restores `dist` without the `.tsbuildinfo` that describes it, so `tsc` would skip files whose output is stale. Sets `removeComments: true`, which is only appropriate for output that ships no declarations. Note: `target`/`lib` must be revisited when the published-package Node support matrix is decided (see [CONTRIBUTING.md → "Versioning & publishing"](../../../CONTRIBUTING.md#versioning--publishing)).
- **`library.json`** — `base.json` plus what a published library needs: `declaration` + `declarationMap`, and `removeComments: false` so JSDoc survives into the emitted `.d.ts` (hover documentation for consumers dies otherwise).
- **`nest-library.json`** — `library.json` plus legacy decorator support: `experimentalDecorators` + `emitDecoratorMetadata` (NestJS DI, `@nestjs/swagger` and `class-transformer` read `design:*` metadata, which only legacy decorators emit). Caveat: with target ESNext, `tsc` emits class fields with define semantics (`useDefineForClassFields` defaults to `true`) while the SWC transform used for Vitest sets it to `false`; decorated DTO/entity classes rely on decorator metadata, not field-initialization order, so both behave identically in practice.

## Usage

Add the package as a `workspace:*` devDependency and extend the preset that fits:

```jsonc
// packages/<name>/tsconfig.json
{
  "extends": "@shared/tsconfigs/library.json", // or nest-library.json for decorator packages
  "include": ["src", "vitest.config.ts"],
}
```

See [CONTRIBUTING.md → "TypeScript"](../../../CONTRIBUTING.md#typescript) for the two-tsconfig pattern (`tsconfig.json` + `tsconfig.build.json`) used by every package.
