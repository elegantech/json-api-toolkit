# Resources

A resource is a class with `@JsonApiResource()`, which names its JSON:API type:

```ts
import {
  JsonApiResource,
} from '@elegantech/json-api-nestjs-typeorm/decorators';

@Entity()
@JsonApiResource({ resourceType: 'articles' }) // [!code highlight]
export class Article {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @Column('varchar')
  title?: string;

  @ManyToOne(() => Author)
  author?: Author;
}
```

- **Columns are attributes, and relations are relationships.** The package reads both from the metadata of TypeORM, so there is nothing to list by hand.
- **A relation is a relationship when its target is a resource too.** One to a class without `@JsonApiResource()` is left out of the document.
- **What clients may do with each field** is declared on the property: see [Field access](/nestjs/field-access).

## No inheritance contract

Resources are discovered through TypeORM's metadata storage (`isTypeOrmEntityClass`), never through a mandatory base class. Any `@Entity()` works as it is.

`CrudServiceBase` and `CrudControllerBase` are optional too: they save the code of the usual operations, and a service that builds its own queries can use the helpers they are made of:

```ts
import {
  buildFindManyOptions,
  buildFindOneOptions,
  scopeWhere,
} from '@elegantech/json-api-nestjs-typeorm/query';
```

## Resource classes that are not persisted

A plain class, one that is not an entity, can be a resource too: the result of an RPC-style operation, for example.

- Its success response is documented as a JSON:API document around the `@ApiProperty` schema of the class, with the [`@JsonApiResourceField` documentation](/nestjs/documenting-fields) merged in.
- It serializes without relationships.
- Declare its `id` property without `@ApiProperty`, so it is not repeated inside `attributes`.

## Leaving attributes out

`fieldsExclude` on `@JsonApiResource()` lists attributes that are never serialized. It means "not serialized" and nothing more: for a field that must stay secret, read the warning in [Field access](/nestjs/field-access#hidden-is-not-secrecy).
