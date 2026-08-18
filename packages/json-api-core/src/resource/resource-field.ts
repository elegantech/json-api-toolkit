/**
 * Per-field access declaration. Framework layers attach it to a resource property (in the NestJS + TypeORM package,
 * through the `@JsonApiResourceField` property decorator) and every derived surface — OpenAPI, validation,
 * serialization — reads this one declaration instead of repeating itself.
 *
 * Pure data, no imports: an implementation built on something other than class-validator and TypeORM reads exactly the
 * same thing.
 *
 * **Restrictive-only.** Both members are optional and each one only narrows: absent means the default, and the default
 * is fully readable and fully writable. Two orthogonal axes — `hidden` is about output, `readOnly` about input — so
 * legitimate combinations stay expressible (`{ hidden: true, readOnly: 'onUpdate' }` is a write-once secret) while each
 * axis is a union, making contradictory values a compile error.
 */
export interface IJsonApiResourceFieldOptions {
  /**
   * Omitted from serialized responses. Still writable unless `readOnly` says otherwise.
   */
  hidden?: true;

  /**
   * `true` = never writable · `'onUpdate'` = settable on create, immutable afterwards.
   */
  readOnly?: true | 'onUpdate';
}

/**
 * Resolved field access — the three independent permissions each surface consumes: the serializer reads `readable`, the
 * create document `creatable`, the update document `updatable`.
 *
 * **Derived, never declared.** Consumers only ever write {@link IJsonApiResourceFieldOptions}; a resolver combines that
 * declaration with whatever the persistence layer already knows (ORM-managed columns, non-updatable columns) and any
 * resource-level exclusion, then produces this shape. Sources combine restrictively: a `false` from any of them wins,
 * so no source can grant back what another took away.
 */
export interface IJsonApiFieldAccess {
  /**
   * Serialized in responses.
   */
  readable: boolean;

  /**
   * Accepted in a create document.
   */
  creatable: boolean;

  /**
   * Accepted in an update document.
   */
  updatable: boolean;
}
