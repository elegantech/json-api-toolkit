import type { IJsonApiResourceFieldOptions, ResourceClass } from '@elegantech/json-api-core';

import { JSON_API_RESOURCE_FIELD_METADATA } from '#/constants.js';

// Re-exported for facade parity with the declaration model living in core.
export type { IJsonApiFieldAccess, IJsonApiResourceFieldOptions } from '@elegantech/json-api-core';

/**
 * Property decorator declaring how a single resource field may be used: `hidden` keeps it out of serialized responses,
 * `readOnly` keeps it out of the write documents, `filterable: false` keeps it out of `filter[...]` and `sortable:
 * false` out of `sort`. Every access member only ever restricts — see {@link IJsonApiResourceFieldOptions} — so the
 * declaration can narrow what the ORM allows but can never widen it.
 *
 * It is also where the field is documented: `description`, `example` (or `examples`) and `deprecated` reach the OpenAPI
 * schema of every document that declares the field. They win over the JSDoc the `@nestjs/swagger` CLI plugin extracts,
 * member by member; an `@ApiProperty` on an entity is not read at all, because the generated documents own their
 * schema. Declaring both `example` and `examples` throws here, when the class is defined.
 *
 * The three axes are independent: `hidden` hides a field from responses and from nothing else, so it stays probeable
 * through `filter` and its ordering stays observable through `sort`. A genuinely secret field declares all three — `{
 * hidden: true, filterable: false, sortable: false }`.
 *
 * Applies to TypeORM entities and to plain resource classes alike; on a plain class it is the only source of field
 * access, since there is no ORM metadata to derive anything from. Read it back with `resolveJsonApiFieldAccess`
 * (`#/utils/`), which combines it with TypeORM's own knowledge and the resource-level `fieldsExclude`.
 *
 * The options are stored on the **class** (`target.constructor` — for a non-static property decorator `target` is the
 * prototype) under the property name, so `Reflect.getMetadata` walks the constructor's prototype chain: a field
 * declared on a base class resolves on every subclass, and a subclass may redeclare its own.
 *
 * **A redeclaration replaces, it does not merge.** `Reflect.getMetadata` returns the nearest declaration and stops, so
 * a subclass restating a property its base already declared drops the base's options wholesale: a base declaring
 * `readOnly` under a subclass declaring `hidden` resolves to hidden-but-writable. That is the decided behaviour, not a
 * side effect: it is how configuration decorators behave elsewhere (TypeORM's `@Column`, JsonApiDotNetCore's `[Attr]`),
 * and it keeps the reasoning local — what a subclass declares is what that subclass means, without chasing ancestors.
 * It is safe because it can only ever loosen the _declaration_: ORM auto-detection is applied in a separate pass by
 * `resolveJsonApiFieldAccess` and is therefore never lost, so a redeclaration can never contradict TypeORM. A subclass
 * that wants the parent's restriction too states both members explicitly — `{ hidden: true, readOnly: true }` — which
 * reads completely at the point of declaration. The same goes for the documentation members: a subclass that redeclares
 * a property states its `description` again or goes without one.
 *
 * @since 0.1.0
 */
export const JsonApiResourceField = (options: IJsonApiResourceFieldOptions): PropertyDecorator => {
  return (target, propertyKey) => {
    if (options.example !== undefined && options.examples !== undefined) {
      throw new Error(
        `@JsonApiResourceField on ${target.constructor.name}.${String(propertyKey)} declares both \`example\` and ` +
          '`examples`: use `example` for one sample value, or `examples` for several.'
      );
    }

    Reflect.defineMetadata(JSON_API_RESOURCE_FIELD_METADATA, options, target.constructor, propertyKey);
  };
};

/**
 * Reads back the raw `@JsonApiResourceField` declaration for a property, or `undefined` when the property carries none.
 * Inherited declarations are found through the class' prototype chain.
 *
 * This is the declaration, not the resolved access: prefer `resolveJsonApiFieldAccess` (`#/utils/`) unless you
 * specifically need to know whether something was declared at all.
 *
 * @since 0.1.0
 */
export const getJsonApiResourceFieldOptions = (
  resourceClass: ResourceClass,
  property: string
): IJsonApiResourceFieldOptions | undefined => {
  return Reflect.getMetadata(JSON_API_RESOURCE_FIELD_METADATA, resourceClass, property) as
    | IJsonApiResourceFieldOptions
    | undefined;
};
