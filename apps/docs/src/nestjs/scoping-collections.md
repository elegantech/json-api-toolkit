# Scoping collections

A collection is sometimes only meaningful scoped: the records of one profile, the versions of one lineage. Which tool bounds it depends on where the bound comes from:

| The bound comes from… | Use | Applies to |
| --- | --- | --- |
| the request: the client must send it | `assertRequiredFilters()` in the handler | That route. |
| the resource: always the same | `collectionScope()` in the service | `findAll`. |
| the caller: what they are allowed | `scope` in the options of each call | `findAll`, `findOne`, `update`, `remove`, `restore`. |

## A filter the route requires

A nested route says its scope in the path (`GET /profiles/:profile/logs`). Its flat twin (`GET /logs`) takes the same scope in the filter, and nothing makes the client send it, so it silently means "everyone's".

`assertRequiredFilters` makes the route demand it, and hands back the value it demanded:

```ts
import {
  assertRequiredFilters,
} from '@elegantech/json-api-nestjs-typeorm/utils';

@JsonApiFetchResourceCollection(Log)
findAll(
  @JsonApiCollectionQueryParams(Log) query: JsonApiQueryParamsDto
) {
  // [!code highlight:4]
  const { 'profile.id': profileId } = assertRequiredFilters(
    query.filter,
    ['profile.id']
  );

  return this.logsService.findAllForProfile(profileId, {
    queryParams: query,
  });
}
```

- **Each path must be pinned to one value**: a bare value or an `eq`, as in `filter[profile.id]=…`. `in`, ranges and conditions inside an `or` group do not count, since they may match more than one thing.
- **Otherwise it answers one error for each missing path**, code `json-api/REQUIRED_FILTER`, with `source.parameter` naming it.
- **The status is `400` by default.** Pass `{ status: HttpStatus.FORBIDDEN }` where the filter is what scopes the collection to the caller: there its absence is not a malformed request, but one this caller may not make.

## A bound the resource always has

Where the bound does not come from the request at all, the service declares it once. Override `collectionScope()` on `CrudServiceBase`, and every row `findAll` returns must meet that condition:

```ts
import { CrudServiceBase } from '@elegantech/json-api-nestjs-typeorm';

@Injectable()
export class StaffService extends CrudServiceBase<User> {
  // [!code highlight:3]
  protected override collectionScope(): FindOptionsWhere<User> {
    return { kind: 'staff' };
  }
}
```

- **A `filter[or]` cannot reach past it**: the scope is AND-ed into each branch of the client's `where`.
- **A client condition on the same field narrows it**, and does not replace it: `filter[kind]=customer` matches nothing, not every staff row. A filter on a relation the scope also constrains keeps both conditions.
- **It bounds the collection only**, because an id may address more than the listing shows.
- **`scopeWhere(where, scope)`** is the same merge, for a service that builds its own find options.

```ts
import { scopeWhere } from '@elegantech/json-api-nestjs-typeorm/query';
```

## A bound that depends on the caller

Where a customer reaches the rows of their own profile and an admin every row, the bound travels with the call. `scope` on `IServiceOperationOptions` is the rows the caller may reach, as a TypeORM `where`. A list is several of which one must hold, one for each rule that grants the caller some rows.

```ts
@JsonApiFetchResource(Meal)
findOne(
  @CurrentUser() user: User,
  @Param('meal') id: string,
  @JsonApiResourceQueryParams(Meal) query: JsonApiSingleQueryParamsDto
) {
  // `reachableRows` is yours: the `where` your permission rules grant
  // this user on this resource.
  return this.mealsService.findOne(id, {
    queryParams: query,
    scope: reachableRows(user, Meal), // [!code highlight]
  });
}
```

- **Every operation that resolves rows applies it**, so a listing cannot show what a single read would hide.
- **A row outside it reads as absent** (`404`), not as forbidden.
- **Build it from the permission rules of the caller, never from the client's filter**, and leave it `undefined` for a caller who reaches every row.

## Helpers

### `andScopes(a, b)`

ANDs two scopes, or is whichever exists. It is what `findAll` does with `collectionScope()` and the scope of the caller.

A service uses it to pin a nested collection to the parent the route resolved:

```ts
import { andScopes } from '@elegantech/json-api-nestjs-typeorm/query';

return this.findAll({
  ...options,
  scope: andScopes(options.scope, { profileId }),
});
```

As a key of the client's filter, that condition would answer `400` when the resource declares the field `filterable: false`.

### `assertReachable(id, { scope })`

On `CrudServiceBase`. Answers for a parent a route names, before its children are read or written under it.

- It passes when the row exists and the caller reaches it.
- Otherwise it throws the `EntityNotFoundError` a fetch would raise: the same `404`, without saying which of the two failed.
- It costs an `EXISTS`, not a load.
- `withDeleted: true` reaches a soft-deleted parent.

### `readSingleFilterValue(filter, path)`

The value a filter pins a path to, or `undefined`: `assertRequiredFilters` taken as an answer, not as a refusal.

It is for a collection that demands the parent only from a bounded caller, and lets an unbounded one list everything.

```ts
import {
  readSingleFilterValue,
} from '@elegantech/json-api-nestjs-typeorm/utils';

const profileId = readSingleFilterValue(query.filter, 'profile.id');
```
