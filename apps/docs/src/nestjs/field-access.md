# Field access

What a client may do with a field is declared once, on the property, and every layer obeys it.

## Defaults from TypeORM

Most resources annotate nothing:

- `@CreateDateColumn`, `@UpdateDateColumn`, `@DeleteDateColumn` and `@VersionColumn` are never writable.
- A column declared non-updatable can be set on create, and not changed after.

::: details TypeORM: where `update: false` goes

`update: false` is a member of `ColumnOptions`, which only the form of `@Column` with one options object takes. Write `@Column({ type: 'uuid', update: false })`.

In `@Column('uuid', { update: false })` the second argument is the narrower `ColumnCommonOptions`, which has no `update`, so TypeScript rejects the call.

:::

## `@JsonApiResourceField()`

The decorator declares the rest:

| Option                 | Effect                                  | In OpenAPI  |
| ---------------------- | --------------------------------------- | ----------- |
| `hidden: true`         | Left out of responses. Still writable.  | `writeOnly` |
| `readOnly: true`       | Left out of both write documents.       | `readOnly`  |
| `readOnly: 'onUpdate'` | Accepted on `POST`, refused on `PATCH`. |             |
| `filterable: false`    | Refused in `filter[...]`.               |             |
| `sortable: false`      | Refused in `sort`.                      |             |

```ts
import {
  JsonApiResourceField,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

// A secret written once.
@Column({ type: 'varchar' })
@JsonApiResourceField({ hidden: true, readOnly: 'onUpdate' }) // [!code highlight]
recoveryCode?: string;
```

- **Options combine, and only ever restrict.** A declaration can narrow what the ORM allows, and never widen it.
- **One declaration drives every surface**: the create document, the update document, the served resource object, the serializer, the `fields` and `sort` enums, the documentation of `filter`, and the query layer.
- **A refusal is an error, not a silence.** Sending a read-only field is a `403` that names it, or the `422` of a field that does not exist when it is also hidden. Filtering or sorting by a field the resource refuses is a `400`, like a field it does not have.

The same decorator also documents the field: see [Documenting fields](/nestjs/documenting-fields).

## `hidden` is not secrecy

::: warning

A hidden field stays filterable and sortable: `filter[secret][like]=a%` still probes its value, and `sort=secret` still leaks its order.

**A secret field declares all three: `{ hidden: true, filterable: false, sortable: false }`.**

:::

The three axes (output, input, query) are independent by design. A resource may hide a column because what it serves is derived from it, such as a `jsonb` map of locales whose resolved text is what ships, while searching inside it is exactly what the column is for.

The resource-level `fieldsExclude` means "not serialized" and nothing more, for the same reason.

## On a relationship

`hidden: true` on a relation covers its whole read surface: no linkage, nothing in the compound document, and the relation is refused as an `include` target.
