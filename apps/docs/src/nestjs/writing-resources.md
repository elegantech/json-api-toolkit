# Writing resources

The create document, the update document and the served resource object are generated from the entity, one each. `JsonApiValidationPipe` checks a body against its document before the handler runs.

| The document… | Answers | `code` | `source.pointer` |
| --- | --- | --- | --- |
| names an attribute or a relationship the resource does not have | `422` | `whitelistValidation` | The field. |
| leaves out `type`, or `id` in an update | `422` |  | `/data/type` or `/data/id` |
| is of a `type` the endpoint does not serve | `409` | `MatchesResourceType` | `/data/type` |
| updates a resource with the `id` of another | `409` | `json-api/RESOURCE_ID_MISMATCH` | `/data/id` |
| creates a resource and names its `id` | `403` | `json-api/CLIENT_GENERATED_ID` | `/data/id` |
| sets a field the resource serves and clients cannot write | `403` | `json-api/READ_ONLY_FIELD` | The field. |
| links to a resource that does not exist | `404` | `json-api/RELATED_RESOURCE_NOT_FOUND` | The `id` that names it. |
| links to a resource by its `lid` alone | `422` | `json-api/UNSUPPORTED_LOCAL_ID` | The `lid`. |
| sends `null` for an attribute whose column is `NOT NULL` | `422` |  | The attribute. |
| leaves out a relationship the document requires | `422` |  | `/data/relationships/<name>` |
| unlinks a relationship the resource cannot exist without | `422` | `json-api/REQUIRED_RELATIONSHIP` | `/data/relationships/<name>/data` |

## Fields the resource does not have

The pipe validates with `forbidNonWhitelisted`, so an attribute or a relationship outside the generated document is **refused, not stripped** from the body behind a `200`. Nothing of such a request is applied.

## Members that are ignored

JSON:API tells a server to go on without the members it does not know, so these change nothing in the answer:

- **The ones JSON:API does not define**, in the document, the resource object, a relationship or an identifier: `{ "data": { … }, "foo": 1 }`. They are dropped before the handler runs.
- **The [@-members](https://jsonapi.org/format/1.1/#document-member-names-at-members)**, whose name starts with `@`. They are annotations of the client, also among the attributes, where `@note` is not an attribute. The value of an attribute is not touched: an `@type` inside a `jsonb` one is stored.
- **The ones this package has no use for**: `meta`, `links`, `jsonapi`, `included`, and the `lid` of the resource.

This applies to the generated documents. A class that extends one keeps the members it declares, and a [document written by hand](/nestjs/validation) refuses what it does not.

::: tip

Ignoring a member hides a misspelled one: an update with `atributes` answers `200` and changes nothing. While a client is being developed, [`refuseUnknownMembers`](/nestjs/configuration#refuseunknownmembers) answers it with a `422`.

:::

## Fields clients cannot write

A field that responses carry and the document does not accept answers `403`, with the code `json-api/READ_ONLY_FIELD`:

- One TypeORM maintains, such as a `@CreateDateColumn`.
- One the entity declares [`readOnly`](/nestjs/field-access), on the operations it covers.
- One the options of `getJsonApiCreateDto` or `getJsonApiUpdateDto` leave out.

One that is also `hidden` answers the `422` of a field that does not exist, so the answer does not reveal it.

A document that was just read carries fields like these, so a client sends back only the ones it changes.

## `type` and `id`

- **`type` is required, and `id` too in an update.**
- **A `type` the endpoint does not serve answers `409`**, with that error alone, whatever else the document gets wrong.
- **An update with the `id` of another resource answers `409`.** `CrudServiceBase.update` compares it with the id the route resolved, so a route like `/me` is checked against the resource it stands for.
- **An identifier inside `relationships`** takes the type of its relationship when it leaves it out. Another type there is a `422`.

## Ids the client generates

The server assigns ids, and JSON:API answers a client-generated one with `403`.

The create document has no `id` in its schema, and `CrudServiceBase.create` refuses one too, for a body that reaches it another way.

## Partial updates

**A `PATCH` changes only the attributes it carries.** JSON:API reads an attribute missing from an update as unchanged:

- Every attribute of the update document can be left out, even one the entity requires on create.
- `CrudServiceBase.update` leaves an omitted attribute as it is.
- An attribute that is sent is validated as on create.

To leave an attribute alone, omit it: `null` is not the way. The create document is unaffected.

## `null` on a `NOT NULL` attribute

An entity marks an attribute `@IsOptional()` so that a create can omit it. class-validator reads that as "skip every validator on `null` **or** `undefined`", which would let an explicit `null` reach the database constraint.

The generated documents narrow that to `undefined` for every attribute with a real, non-nullable column:

- Omitting the attribute still works.
- Sending `"attr": null` is a validation error.
- A `nullable` column keeps accepting `null`.

Nothing is annotated on the entity.

## Relationships to resources that do not exist

One error for each missing resource, with `source.pointer` at the `id` that names it (`/data/relationships/author/data/id`). Nothing is written.

The create, update and to-many relationship methods of `CrudServiceBase` answer it when PostgreSQL refuses the write over a foreign key. So:

- A relationship whose column has no such constraint is not checked.
- One whose foreign key is on the other side, such as a one-to-many, or whose relation has `cascade`, is looked up before the write, because the database would refuse nothing. It costs a query for each one the document names.
- An integer id too large for the key of its resource is refused in any relationship, with or without a constraint.
- A foreign key that fails while every resource the document names exists is still a `500`: the application wrote the wrong id, not the client.

## Requiring a relationship

Relationships are optional in a generated write document, because a nested route takes the parent from its path. Requiring one is opt-in:

```ts
import {
  getJsonApiCreateDto,
} from '@elegantech/json-api-nestjs-typeorm/dto';

getJsonApiCreateDto(Entity, { requiredRelationships: ['profile'] });
```

| The document…                         | `422` at                           |
| ------------------------------------- | ---------------------------------- |
| omits the relationship                | `/data/relationships/profile`      |
| has no `relationships` object at all  | `/data/relationships`              |
| sends `{ "data": null }` for a to-one | `/data/relationships/profile/data` |

The schema marks both as required. A key the document does not declare (misspelled, excluded, or not writable on that operation) throws when the document is built, so no requirement is left with nothing to enforce it.

## Ids from the route

`assertResolvableId(Entity, id, entityManager)` refuses, as a `404`, an id the primary key of the entity could never hold:

- One that is not a uuid, when the key is a `uuid`.
- One that is not made of digits, when the key is an integer.
- An integer too large for the column, on PostgreSQL and CockroachDB. This one needs the `entityManager`, which is optional, to know the size of the column.

`CrudServiceBase` already applies it to the id of the resource itself on every operation that takes one. Call it yourself when a service takes an id from the route and looks up **another** entity with it, such as a nested create that resolves its parent:

```ts
import {
  assertResolvableId,
} from '@elegantech/json-api-nestjs-typeorm/utils';

assertResolvableId(Profile, profileId, this.entityManager);
```

A malformed id in the path is then _not found_, where it would abort the statement in PostgreSQL. Its code is `json-api/INVALID_RESOURCE_ID` and its `detail` gives the reason, so a client that built the URL wrong can tell it from a resource that does not exist:

```json
{
  "errors": [
    {
      "status": "404",
      "code": "json-api/INVALID_RESOURCE_ID",
      "title": "Resource Not Found",
      "detail": "Id 'undefined' of type 'profiles' is not valid: it must be a UUID.",
      "meta": { "value": { "id": "undefined" } }
    }
  ]
}
```
