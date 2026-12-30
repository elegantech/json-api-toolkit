import { getMetadataStorage } from 'class-validator';

import type { ClassType } from '@elegantech/json-api-core';

import { JSON_API_OBJECT_METADATA } from '#/constants.js';

/**
 * What a generated class describes of a JSON:API document, for {@link dropIgnoredMembers}.
 */
interface IJsonApiObjectShape {
  /**
   * Whether the members are the fields of a resource, `attributes` or `relationships`, and not the ones JSON:API
   * defines.
   */
  holdsFields: boolean;

  /**
   * The classes of the members that are JSON:API objects too.
   */
  nested: Readonly<Record<string, ClassType<object>>>;
}

/**
 * Marks a generated class as an object JSON:API defines: a document, a resource object, a relationship or an
 * identifier. The members it does not declare are ignored.
 *
 * @internal
 */
export const markJsonApiObject = (target: object, nested: IJsonApiObjectShape['nested'] = {}): void => {
  Reflect.defineMetadata(
    JSON_API_OBJECT_METADATA,
    { holdsFields: false, nested } satisfies IJsonApiObjectShape,
    target
  );
};

/**
 * Marks a generated class as the `attributes` or the `relationships` of a resource. A field the resource does not have
 * is an error, so only the @-members are ignored.
 *
 * @internal
 */
export const markJsonApiFields = (target: object, nested: IJsonApiObjectShape['nested'] = {}): void => {
  Reflect.defineMetadata(JSON_API_OBJECT_METADATA, { holdsFields: true, nested } satisfies IJsonApiObjectShape, target);
};

const readShape = (target: object): IJsonApiObjectShape | undefined =>
  Reflect.getMetadata(JSON_API_OBJECT_METADATA, target) as IJsonApiObjectShape | undefined;

/**
 * Whether `target` is a document this package generates, or a class that extends one.
 *
 * @internal
 */
export const isJsonApiDocument = (target: object): boolean => readShape(target) !== undefined;

/**
 * The members `target` declares, and among them the ones a subclass of the generated class declares on its own.
 */
const readDeclaredMembers = (
  target: ClassType<object>
): { declared: ReadonlySet<string>; redeclared: ReadonlySet<string> } => {
  let generated = target;

  while (!Reflect.hasOwnMetadata(JSON_API_OBJECT_METADATA, generated)) {
    generated = Object.getPrototypeOf(generated) as ClassType<object>;
  }

  const metadatas = getMetadataStorage().getTargetValidationMetadatas(target, '', false, false);

  return {
    declared: new Set(metadatas.map(({ propertyName }) => propertyName)),
    redeclared: new Set(
      metadatas
        .filter((metadata) => typeof metadata.target === 'function' && metadata.target.prototype instanceof generated)
        .map(({ propertyName }) => propertyName)
    ),
  };
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A copy of `value`, a document of class `target`, without the members [a server must
 * ignore](https://jsonapi.org/format/1.1/#document-structure): the ones JSON:API does not define and the
 * [@-members](https://jsonapi.org/format/1.1/#document-member-names-at-members).
 *
 * - `keepUnknown` leaves the first ones in, for the validation to refuse them.
 * - What `attributes` and `relationships` name is never unknown here: whether the resource has the field is for the
 *   validation to say.
 * - The value of an attribute is data of the application, so nothing inside it is dropped.
 * - A class that extends a generated one keeps the members it declares, and what is inside them is its own.
 *
 * @internal
 */
export const dropIgnoredMembers = (
  value: unknown,
  target: ClassType<object>,
  options: { keepUnknown: boolean }
): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => dropIgnoredMembers(item, target, options));
  }

  const shape = readShape(target);

  if (shape === undefined || !isObject(value)) {
    return value;
  }

  const { declared, redeclared } = readDeclaredMembers(target);

  const isIgnored = (member: string): boolean =>
    !declared.has(member) && (member.startsWith('@') || !(shape.holdsFields || options.keepUnknown));

  return Object.fromEntries(
    Object.entries(value)
      .filter(([member]) => !isIgnored(member))
      .map(([member, content]) => {
        const nested =
          Object.hasOwn(shape.nested, member) && !redeclared.has(member) ? shape.nested[member] : undefined;

        return [member, nested === undefined ? content : dropIgnoredMembers(content, nested, options)];
      })
  );
};
