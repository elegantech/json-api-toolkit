# @elegantech/json-api-core

## 0.11.1

### Documentation

- State the version that added each exported declaration with `@since` in its docblock, so an editor shows it where the declaration is used. A member added after its declaration, such as an option of the module or an error code, carries its own. ([`34d8b8f`](https://github.com/elegantech/json-api-toolkit/commit/34d8b8f9dfe16242cba01784b411d907600bc500))

## 0.9.0

### Bug Fixes

- Add `parseMediaTypes`, which reads the media types of an `Accept` or a `Content-Type` with their parameters, and `findJsonApiContentTypeDefect` and `findJsonApiAcceptDefect`, which say why a request header cannot be taken as the JSON:API media type: a parameter other than `ext` and `profile`, an extension, more than one media type. `includesJsonApiMediaType` still ignores the parameters. ([`8566767`](https://github.com/elegantech/json-api-toolkit/commit/8566767a2625da99d6468a79fa68ff4f8ee599e2))

## 0.5.1

### Documentation

- Shorten the README to a landing page: what the package does, how to install it and a quick start. The guides it held are now in the documentation site, at https://elegantech.github.io/json-api-toolkit/. ([`d989dbf`](https://github.com/elegantech/json-api-toolkit/commit/d989dbff1f19aac2f937fda20cc0fac10deb451a))

## 0.4.0

### Features

- Add `parseFilterParameters`, which translates the `filter` parameters of a URL into the structure the packages read, and `formatFilterParameter`, which writes the name of one. ([`8abe21b`](https://github.com/elegantech/json-api-toolkit/commit/8abe21b5a9c665ecbea93dbb8e631b46c2f0b064))

## 0.2.0

### Code Refactoring

- Remove the legacy body types from `/types`: `ILegacyResourceBody`, `ILegacyResourceBodyData`, `ILegacyNestedObject` and `LegacyFieldValue`. They described a flat request body that is not a JSON:API document. ([`983278e`](https://github.com/elegantech/json-api-toolkit/commit/983278e19c980ef6572775ee1514a7badd819aa1))

## 0.1.1

### Other Changes

- Add `keywords`, `author`, `homepage` and `bugs` to the package manifest. ([`43c3716`](https://github.com/elegantech/json-api-toolkit/commit/43c371640154aae19419622f1130423d2e115886))

## 0.1.0

### Features

- Initial release of the framework-agnostic base of the toolkit. ([`321707c`](https://github.com/elegantech/json-api-toolkit/commit/321707c8d79e39c32bce9eb2a2efed8375625795))

  - TypeScript types for JSON:API documents, resources, relationships and errors.
  - Specification constants: the media type and the supported versions.
  - The `$`-prefixed filter dialect: its operators, grammar predicates and query parameter types.
  - Utilities: pagination meta builders and JSON Pointer helpers.
