/**
 * Per-field declaration: how a field may be used, and how it is documented. Framework layers attach it to a resource
 * property (in the NestJS + TypeORM package, through the `@JsonApiResourceField` property decorator) and every derived
 * surface — OpenAPI, validation, serialization, query translation — reads this one declaration instead of repeating
 * itself. Attributes and relationships alike: both are fields of the resource and both resolve through the same axes.
 *
 * Pure data, no imports: an implementation built on something other than class-validator and TypeORM reads exactly the
 * same thing.
 *
 * **Restrictive-only access.** Every access member (`hidden`, `readOnly`, `filterable`, `sortable`) is optional and
 * each one only narrows: absent means the default, and the default is fully readable, fully writable, filterable and
 * sortable.
 *
 * **Documentation members change no behaviour.** `description`, `example` / `examples` and `deprecated` describe the
 * field to whoever reads the API documentation, in OpenAPI's own vocabulary, and play no part in resolving its access.
 *
 * **Three independent axes** — output (`hidden`), input (`readOnly`) and query surface (`filterable` / `sortable`),
 * mirroring JsonApiDotNetCore's `AllowView` ⊥ `AllowCreate`/`AllowChange` ⊥ `AllowFilter`/`AllowSort`. Every legitimate
 * combination stays expressible (`{ hidden: true, readOnly: 'onUpdate' }` is a write-once secret) and each axis is a
 * union or a literal, making contradictory values a compile error.
 *
 * > **`hidden` is not secrecy.** It removes a field from responses and from nothing else: a hidden field stays filterable
 * > and sortable, so `filter[secret][like]=…` still probes its value and `sort=secret` still leaks its ordering. That is
 * > deliberate — a resource may hide a column because what it serves is derived from it (a jsonb locale map whose
 * > resolved text ships instead) while searching inside it is exactly what the column is for. A genuinely secret field
 * > must declare all three: `{ hidden: true, filterable: false, sortable: false }`.
 *
 * @since 0.1.0
 */
export interface IJsonApiResourceFieldOptions {
  /**
   * Omitted from serialized responses. Still writable unless `readOnly` says otherwise, and still filterable and
   * sortable unless `filterable` / `sortable` say otherwise.
   *
   * On a relationship this covers the whole read surface of the relation: no linkage, nothing in the compound document,
   * and the relation is refused as an `include` target.
   */
  hidden?: true;

  /**
   * `true` = never writable · `'onUpdate'` = settable on create, immutable afterwards.
   */
  readOnly?: true | 'onUpdate';

  /**
   * Refused in `filter[...]`.
   */
  filterable?: false;

  /**
   * Refused in `sort`.
   */
  sortable?: false;

  /**
   * What the field means, documented as its OpenAPI `description` in every document that declares it.
   */
  description?: string;

  /**
   * One sample value, documented as the OpenAPI `example`. Several go in `examples` instead — declaring both is an
   * error. Attributes only: a relationship's linkage has a fixed shape, so there is nothing to exemplify.
   */
  example?: unknown;

  /**
   * Several sample values, documented as the OpenAPI `examples` array. The plural of `example`, with the same rules.
   */
  examples?: readonly unknown[];

  /**
   * Still served and accepted, but on its way out: documented as `deprecated`. Nothing changes at runtime.
   */
  deprecated?: true;
}

/**
 * Resolved field access — the five independent permissions each surface consumes: the serializer reads `readable`, the
 * create document `creatable`, the update document `updatable`, the query translation `filterable` and `sortable`.
 *
 * **Derived, never declared.** Consumers only ever write {@link IJsonApiResourceFieldOptions}; a resolver combines that
 * declaration with whatever the persistence layer already knows (ORM-managed columns, non-updatable columns) and any
 * resource-level exclusion, then produces this shape. Sources combine restrictively: a `false` from any of them wins,
 * so no source can grant back what another took away.
 *
 * The permissions are genuinely independent — in particular `readable: false` implies nothing about `filterable` or
 * `sortable`, and a resource-level exclusion narrows `readable` alone. See {@link IJsonApiResourceFieldOptions} for the
 * trade-off that follows.
 *
 * @since 0.1.0
 */
export interface IJsonApiFieldAccess {
  /**
   * Serialized in responses. On an attribute that is its value; on a relationship it is the linkage, the related
   * resource objects in `included`, and whether `?include` accepts the relation at all — a relation nothing may read is
   * refused there exactly like an unknown one.
   */
  readable: boolean;

  /**
   * Accepted in a create document — as an attribute, or as linkage in its `relationships` object.
   */
  creatable: boolean;

  /**
   * Accepted in an update document — as an attribute, or as linkage in its `relationships` object.
   */
  updatable: boolean;

  /**
   * Accepted as a `filter[...]` target. Independent of {@link IJsonApiFieldAccess.readable}: an unreadable field stays
   * filterable unless it declares otherwise.
   */
  filterable: boolean;

  /**
   * Accepted as a `sort` field. Independent of {@link IJsonApiFieldAccess.readable}: an unreadable field stays sortable
   * unless it declares otherwise.
   */
  sortable: boolean;
}
