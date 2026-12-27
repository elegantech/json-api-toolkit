# Filtering

The first brackets of a `filter` parameter hold the path of a field, with dots between its names, and the second ones an operator:

- `filter[status]=active`: a field equals a value.
- `filter[age][gte]=18`: a field against an operator.
- `filter[author.name][ilike]=jane`: a field of a relation, with a dot between the names.
- `filter[or][0][status]=active` and `filter[or][1][author.name][ilike]=jane`: alternatives, in numbered groups.

The operators, and how conditions combine, are in [The filter dialect](/core/filter-dialect). This page is about what this package does with them.

## In this package

- **A handler reads the filter as code writes it.** `JsonApiModule` and the query-params decorators translate the names once, so `query.filter` has `$` operators and nested relations (`{ author: { name: { $ilike: 'jane' } } }`), like a filter a service builds.
- **A value is read for the type of its column**, never by its looks. `filter[code]=007` is the number 7 on an integer column and the text `007` on a text one, where `null` and `true` are plain text too: a field with no value is matched with `isnull`.
- **`like` and `ilike` search anywhere in the text** when the value has no `%`, and take the value as the pattern when it has one.
- **The array and dictionary operators need PostgreSQL**: array columns, and `jsonb` ones.
- **A path takes up to 20 names.** A longer one answers `400`.

## Names that are refused

A name [the specification does not allow](https://jsonapi.org/format/1.1/#query-parameters-custom), or one pair of brackets for each relation, answers `400` with the right spelling in `detail`:

| The client sent            | `detail` gives the spelling |
| -------------------------- | --------------------------- |
| `filter[age][$gte]=18`     | `filter[age][gte]`          |
| `filter[author][name]=x`   | `filter[author.name]`       |
| `filter[$or][0][status]=a` | `filter[or][0][status]`     |

## Values that are refused

A value the column cannot hold answers `422`, with its parameter in `source.parameter` and the reason in `detail`. The `code` is the one the validation of a body gives to the same mistake:

| The column is | It takes | `code` |
| --- | --- | --- |
| an integer | Digits, with an optional sign. On PostgreSQL and CockroachDB, only as large as the column. | `isInt` |
| a decimal | A number. | `isNumber` |
| a boolean | `true`, `false`, `1` or `0`. | `isBoolean` |
| an enum | One of its values. | `isEnum` |
| a UUID | A UUID. | `isUuid` |
| a date, a time or both | ISO 8601: `2026-12-31`, `2026-12-31T23:59:59Z` or `23:59:59`. | `isIso8601` |
| `jsonb` | JSON. | `isJson` |
| an array | A whole array, `{a,b}`. `arrayContains` and `arrayOverlap` take a list of members. | `isArray` |

- `isnull` takes the values of a boolean on any column, and it is what matches a field with no value: `null` is one more text on a text column, and is refused on the rest.
- `like` and `ilike` need a text column. On any other they answer `422`, with the code `IsJsonApiFilter`.
- In a URL, the `+` of a time offset is written `%2B`, because a `+` is read as a space.
- A type that is not in the table, such as `inet`, is not checked. The database refuses its wrong values, and the answer is a `500`.

A service that calls `buildWhere` or `buildFindManyOptions` passes its `EntityManager` as the last argument, optional, to have the size of the numbers checked too.

## A handler with its own query class

A handler that takes a plain `@Query()` with a class of its own, not one that extends `JsonApiQueryParamsDto`, marks its `filter` with `@IsJsonApiFilter()`. Without it the filter arrives as the URL spells it.

```ts
import type { JsonApiFilterDto } from '@elegantech/json-api-core';

import {
  IsJsonApiFilter,
} from '@elegantech/json-api-nestjs-typeorm/dto';

export class SearchQueryDto {
  @IsOptional()
  @IsObject()
  @IsJsonApiFilter() // [!code highlight]
  filter?: JsonApiFilterDto;
}
```

## Moving from the names of earlier versions

Earlier versions had a `$` in the URL and nested relations in brackets: `filter[age][$gte]`, `filter[author][name]`, `filter[$or][0][status]`. An application whose clients cannot change all at once accepts both forms, even in one request:

```ts
import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

JsonApiModule.forRoot({ legacyFilterNames: true });
```

- It is off by default, and an application does not conform to JSON:API while it is on. It will be removed in 1.0.
- While it is on, the last brackets are an operator whenever they name one: `filter[author][in]` compares `author`, and a field called `in` is written `filter[author.in]`.
- Errors about a field or its value name the parameter in the new form, even when the client sent the old one, and so does the OpenAPI document.
