# Declaring a resource: design notes

Ideas for how a resource declares its fields and relationships, and what the current generation-from-entity approach gets wrong. Nothing here is implemented yet — it is the shape to aim for, plus the reasons.

## The problem with deriving everything from the entity

A factory that reads an ORM entity and emits the write documents gets a lot for free: add a column and it shows up, with its validators, in every document. The cost shows up as soon as a resource needs anything the entity cannot express.

**Three separate axes end up as separate options.** Which members appear, which are removed, and which are mandatory are three different questions, and folding them into one list forces the caller to answer all three at once:

```ts
// `relationships` is a whitelist: naming one hides the rest.
relationships: ['profile']; // profile is the ONLY relation
relationshipsExclude: ['profile']; // everything except profile
requiredRelationships: ['profile']; // profile must be named
```

The third option cannot be merged into the first without making enumeration mandatory — and an enumeration that must be kept in sync with the entity fails silently when someone adds a relation and forgets the list.

**Requiredness cannot be inferred from the schema.** The obvious rule — a `NOT NULL` foreign key means the relationship is required — is wrong whenever the SERVER supplies the value. A sleep record whose `durationUnit` column is `NOT NULL` still accepts a document without it, because the server derives the duration from a start/end pair and resolves the unit itself. What decides is _who supplies it_, and the entity does not know.

**The same entity needs documents with opposite rules.** One resource can be created two ways: on its own collection, naming its parent as a relationship, and nested under that parent, where the parent comes from the URL and must NOT appear in the body. Those are two documents over one entity with contradictory requirements, so the declaration cannot live on the entity or on the resource — it belongs to the document.

## Explicit declaration, Laravel-style

The alternative is to declare every member, the way Laravel's JSON:API packages do — a resource lists its fields and relations instead of deriving them:

```ts
const HydrationLog = Resource.of('customer-hydration-logs', {
  attributes: {
    issuedAt: Field.dateTime().optional(),
    amountValue: Field.number().positive(),
  },
  relationships: {
    profile: Field.relationship('customer-profiles').required(),
    measurementUnit: Field.relationship('measurement-units').required(),
  },
});
```

What this buys:

- **One axis instead of three.** Presence, absence and requiredness are properties of each member, not three parallel lists to keep aligned.
- **Options can nest**, which the flat-list shape cannot express: per-member validation, serialization, sparse-fieldset behaviour, write-only vs read-only, whether a relation is includable.
- **The declaration is the documentation.** Reading the resource tells you the contract without cross-referencing an entity and three option arrays.

What it costs:

- **Every member is typed twice** — once in the entity, once here — and they can drift. Deriving prevents that drift by construction.
- **Adding a column stops being free.** For an API that mirrors its tables closely, that is real friction repeated on every change.

## Two modes, not one

Both approaches are right for different resources, so the toolkit should offer both rather than picking a side:

- **Implicit** — derived from the entity, for resources that mirror a table. Fast to write, keeps up with the schema on its own.
- **Explicit** — declared member by member, for resources whose contract is not their table: RPC-ish endpoints, composites, projections, anything with two documents over one entity.

The explicit form should be able to _start_ from the implicit one, so a resource can derive its members and then override the few that need it, instead of choosing between all-or-nothing.

## If the list form stays

Should the array shape survive somewhere, the mixed form reads better than a third parallel option:

```ts
relationships: ['measurementUnit', { name: 'profile', required: true }];
```

A bare string means "present, not required". The catch is the one above: since `relationships` is a whitelist, marking one member forces listing them all. Worth it only if the whitelist semantics change too — for instance a map that says what it is doing:

```ts
relationships: {
  mode: 'exclude',
  exclude: ['profile'],
}
```

## Typing the option keys

Option arrays typed as `string[]` accept typos silently: a misspelled member is simply never matched, and nothing fails until someone reads the OpenAPI output. Typing them against the entity (`keyof TEntity`) closes that.

Two caveats found while looking at this:

- **TypeORM's `Relation<T>` is `type Relation<T> = T`** — a transparent alias that exists to break import cycles at emit time, not to mark anything. So relations cannot be told apart from columns at the type level, and `keyof TEntity` yields both mixed. Still worth it for catching typos.
- The cost is in the signatures, not at runtime: types are erased. A flat `keyof T` is cheap for the compiler — what gets expensive is recursive conditional types and combinatorial unions, neither of which this needs.

## One failure mode worth designing out

When two write documents are generated from one entity, the generated classes derive their names from the entity. Without distinct name seeds, **the second registration overwrites the first** in the OpenAPI schema registry: one document silently loses a member from its published schema. Nothing throws, no test that exercises HTTP notices, and the only symptom is a relationship missing from the docs.

Whatever shape the declaration takes, schema identity should come from the document, not from the entity — so that two documents over one resource cannot collide by construction.
