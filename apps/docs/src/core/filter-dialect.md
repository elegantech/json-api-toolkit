# The filter dialect

JSON:API leaves the filtering strategy to each implementation. This toolkit standardizes one, with [parameter names the specification allows](https://jsonapi.org/format/1.1/#query-parameters-families): **the first brackets hold the path of a field**, with dots between its names, **and the second ones an operator**.

- `filter[status]=active`: a field equals a value.
- `filter[age][gte]=18`: a field against an operator.
- `filter[author.name]=Jane`: a field of a relation, with a dot between the names.
- `filter[or][0][status]=active` and `filter[or][1][role]=admin`: alternatives, in numbered groups.

## Operators

| Operator | Matches | Example |
| --- | --- | --- |
| `eq` | An equal value. The default when a filter names no operator. | `filter[status]=active` |
| `ne` | A different value. | `filter[status][ne]=draft` |
| `gt`, `gte`, `lt`, `lte` | A greater or a lesser value, with or without the bound itself. | `filter[age][gte]=18` |
| `like`, `ilike` | A pattern, minding the case or not. | `filter[title][ilike]=hello` |
| `in` | Any value of a comma-separated list. | `filter[status][in]=draft,published` |
| `between` | A range between two comma-separated bounds. | `filter[age][between]=18,65` |
| `isnull` | `true`: a field with no value. `false`: one that has it. | `filter[deletedAt][isnull]=true` |
| `arrayContains` | An array that holds every value listed. | `filter[tags][arrayContains]=a,b` |
| `arrayOverlap` | An array that holds at least one of them. | `filter[tags][arrayOverlap]=a,b` |
| `valueInAnyKeyEq`, `valueInAnyKeyLike`, `valueInAnyKeyIlike` | A dictionary where the value of some key is equal, or matches. | `filter[data][valueInAnyKeyIlike]=x` |

This package defines the grammar, and an implementation runs it. [The NestJS package](/nestjs/filtering) maps each operator to TypeORM, and supports the last three rows on PostgreSQL alone: array columns and `jsonb` dictionaries.

## Combining conditions

**Every condition must hold**, including several on one field. This is a range, and a contradictory pair matches nothing:

```text
?filter[age][gte]=18&filter[age][lte]=65
```

**`or` is the only way to make conditions alternatives.** Its number says which group a condition belongs to: a row has to meet every condition of at least one group, and every condition outside them.

```text
?filter[tenant]=7
  &filter[or][0][status]=active&filter[or][0][age][gte]=18
  &filter[or][1][role]=admin

# tenant = 7 AND ((status = active AND age >= 18) OR role = admin)
```

## No reserved names

The position tells an operator from a field, so no field name is reserved:

| Parameter             | Compares                                                |
| --------------------- | ------------------------------------------------------- |
| `filter[gte][gte]=18` | A field called `gte`.                                   |
| `filter[or]=x`        | A field called `or`.                                    |
| `filter[or][eq]=x`    | A field called `or`.                                    |
| `filter[or][0][a]=x`  | A field called `a`, in the first group of alternatives. |

`filter[or]` is a group only when a number and a field follow it.

## In code

In code a filter is an object, where nothing but the name tells an operator from a field: **operators and groups take a `$`, and relations nest**.

| In a URL                       | In code                                 |
| ------------------------------ | --------------------------------------- |
| `filter[age][gte]=18`          | `{ age: { $gte: '18' } }`               |
| `filter[author.name][ilike]=j` | `{ author: { name: { $ilike: 'j' } } }` |
| `filter[or][0][status]=active` | `{ $or: [{ status: 'active' }] }`       |

`parseFilterParameters` translates what `qs` makes of a URL into that object, and returns an error with the right spelling for each parameter whose name is not valid. `formatFilterParameter` is its inverse, for one condition.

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

## Names of earlier versions

Earlier versions put the structure of the code in the URL as is: `filter[age][$gte]`, `filter[author][name]`, `filter[$or][0][status]`.

`parseFilterParameters(filter, { legacyNames: true })` accepts those names too, until 1.0. In the NestJS package, the option is [`legacyFilterNames`](/nestjs/filtering#moving-from-the-names-of-earlier-versions).
