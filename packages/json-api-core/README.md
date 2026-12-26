<div align="center">

# @elegantech/json-api-core

**The [JSON:API](https://jsonapi.org) building blocks the rest of the toolkit stands on.**

TypeScript types for documents, resources and errors, the helpers around them, and the toolkit's filter dialect.

[![Documentation](https://img.shields.io/badge/docs-online-blue?logo=vitepress&logoColor=white)](https://elegantech.github.io/json-api-toolkit/core/) [![npm](https://img.shields.io/npm/v/@elegantech/json-api-core)](https://www.npmjs.com/package/@elegantech/json-api-core) [![CI](https://img.shields.io/github/actions/workflow/status/elegantech/json-api-toolkit/code-review.yml?branch=main&label=CI)](https://github.com/elegantech/json-api-toolkit/actions/workflows/code-review.yml) [![Node.js](https://img.shields.io/node/v/@elegantech/json-api-core)](https://nodejs.org) [![License: MIT](https://img.shields.io/npm/l/@elegantech/json-api-core)](./LICENSE)

</div>

- **Framework-agnostic.** Nothing here knows about NestJS, TypeORM or any HTTP library: it serves a server, a client and a test alike.
- **One filter dialect.** A way to write `filter` in a URL and in code, with a parser between the two.

## Install

```sh
pnpm add @elegantech/json-api-core
```

Requires Node.js 24 or later.

## What's inside

- **Types** for the documents of the specification: resource objects, relationships, links, errors and the responses that carry them.
- **The filter dialect**: its operators, and the parser that turns the `filter` of a URL into the object a service reads.
- **Pagination meta**, for a collection whose total is known and for one that only knows whether a next page exists.
- **Helpers** for JSON Pointers, for the JSON:API media type and for the linkage of a relationship.
- **Constants** for the values an implementation repeats: the media type `application/vnd.api+json`, the default page size and the versions of the specification.

[The documentation](https://elegantech.github.io/json-api-toolkit/core/) lists where each one is imported from.

## The filter dialect

JSON:API leaves filtering to each implementation. This toolkit standardizes one way to write it: **the first brackets hold the path of a field, and the second ones an operator**.

- `filter[status]=active`: a field equals a value.
- `filter[age][gte]=18`: a field against one of the 16 operators.
- `filter[author.name]=Jane`: a field of a relation, with a dot between the names.
- `filter[or][0][status]=active` and `filter[or][1][role]=admin`: alternatives, in numbered groups.

In code a filter is an object, where operators and groups take a `$` and relations nest. `parseFilterParameters` translates one form into the other, and says how to spell each name that is not valid:

```ts
import { parseFilterParameters } from '@elegantech/json-api-core/query';

parseFilterParameters({
  'author.name': { ilike: 'jane' },
  or: [{ status: 'active' }],
});
// {
//   filter: {
//     author: { name: { $ilike: 'jane' } },
//     $or: [{ status: 'active' }],
//   },
//   errors: [],
// }

parseFilterParameters({ age: { $gte: '18' } }).errors;
// [
//   {
//     parameter: 'filter[age][$gte]',
//     detail: 'Write this parameter as "filter[age][gte]".',
//   },
// ]
```

**[The filter dialect](https://elegantech.github.io/json-api-toolkit/core/filter-dialect)** has every operator and how conditions combine.

## License

Licensed under the [MIT License](./LICENSE).
