# @elegantech/json-api-testing

## 0.11.1

### Documentation

- State the version that added each exported declaration with `@since` in its docblock, so an editor shows it where the declaration is used. A member added after its declaration, such as an option of the module or an error code, carries its own. ([`34d8b8f`](https://github.com/elegantech/json-api-toolkit/commit/34d8b8f9dfe16242cba01784b411d907600bc500))

### Dependencies

- @elegantech/json-api-core@0.11.1

## 0.9.0

### Dependencies

- @elegantech/json-api-core@0.9.0

## 0.5.1

### Documentation

- Shorten the README to a landing page: what the package does, how to install it and a quick start. The guides it held are now in the documentation site, at https://elegantech.github.io/json-api-toolkit/. ([`d989dbf`](https://github.com/elegantech/json-api-toolkit/commit/d989dbff1f19aac2f937fda20cc0fac10deb451a))

### Dependencies

- @elegantech/json-api-core@0.5.1

## 0.4.0

### Bug Fixes

- Write the filters of `jsonApiQuery` with the names the specification allows: `filter[age][gte]=18`, not `filter[age][$gte]=18`. The object it takes does not change. An earlier version of the server does not read the new names. ([`8abe21b`](https://github.com/elegantech/json-api-toolkit/commit/8abe21b5a9c665ecbea93dbb8e631b46c2f0b064))

### Dependencies

- @elegantech/json-api-core@0.4.0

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
