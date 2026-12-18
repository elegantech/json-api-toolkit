# @elegantech/json-api-testing

## 0.2.0

### Dependencies

- @elegantech/json-api-core@0.2.0

## 0.1.1

### Other Changes

- Add `keywords`, `author`, `homepage` and `bugs` to the package manifest. ([`43c3716`](https://github.com/elegantech/json-api-toolkit/commit/43c371640154aae19419622f1130423d2e115886))

### Dependencies

- @elegantech/json-api-core@0.1.1

## 0.1.0

### Features

- Initial release of the testing utilities for JSON:API services. ([`321707c`](https://github.com/elegantech/json-api-toolkit/commit/321707c8d79e39c32bce9eb2a2efed8375625795))

  - Validators and throwing assertions for documents, resource objects, resource identifiers, error objects and the `Content-Type` header.
  - `expect` matchers, registered and typed for Vitest through `@elegantech/json-api-testing/vitest`.
  - `jsonApiQuery`, a typed query-string builder for the toolkit filter dialect.
  - `jsonApiAgent`, a supertest agent that presets the JSON:API headers.

### Dependencies

- @elegantech/json-api-core@0.1.0
