import { type ArgumentMetadata, HttpStatus } from '@nestjs/common';
import { getMetadataStorage } from 'class-validator';

import { JSON_API_FILTER_CONSTRAINT } from '#/constants.js';
import { JsonApiHttpException } from '#/errors/json-api-http.exception.js';
import { isPlainObject, parseFilterParameters } from '@elegantech/json-api-core';

type ParameterClass = NonNullable<ArgumentMetadata['metatype']>;

const classesWithFilter = new WeakMap<ParameterClass, boolean>();

const declaresFilter = (parameterClass: ParameterClass): boolean =>
  getMetadataStorage()
    .getTargetValidationMetadatas(parameterClass, '', false, false)
    .some(({ propertyName, name }) => propertyName === 'filter' && name === JSON_API_FILTER_CONSTRAINT);

/**
 * Whether the class of a query parameter has a `filter` guarded by `@IsJsonApiFilter()`: the DTOs of this package, and
 * the ones an application derives from them. Each ancestor is asked too, because class-validator leaves out the
 * inherited constraints of a property that a subclass decorates again.
 *
 * @internal
 */
export const hasJsonApiFilter = (parameterClass: ParameterClass): boolean => {
  const known = classesWithFilter.get(parameterClass);

  if (known !== undefined) {
    return known;
  }

  const parent: unknown = Object.getPrototypeOf(parameterClass);

  const found =
    declaresFilter(parameterClass) ||
    (typeof parent === 'function' && parent !== Function.prototype && hasJsonApiFilter(parent as ParameterClass));

  classesWithFilter.set(parameterClass, found);

  return found;
};

/**
 * The query with its `filter` translated from the names of the URL (`filter[author.name][ilike]`) into the structure
 * the rest of the package reads. Anything that is not a query with a `filter` comes back as is.
 *
 * It must run once per request: the result has the `$` operators that a URL may not have, and a second pass would
 * refuse them.
 *
 * @throws JsonApiHttpException 400 with one error for each parameter whose name is not valid.
 *
 * @internal
 */
export const readQueryFilter = (query: unknown, legacyNames: boolean): unknown => {
  if (!isPlainObject(query) || !isPlainObject(query['filter'])) {
    return query;
  }

  const { filter, errors } = parseFilterParameters(query['filter'], { legacyNames });

  if (errors.length > 0) {
    throw new JsonApiHttpException(
      errors.map(({ parameter, detail }) => ({
        status: String(HttpStatus.BAD_REQUEST),
        code: 'badRequest',
        title: 'Invalid filter',
        detail,
        source: { parameter },
      })),
      HttpStatus.BAD_REQUEST
    );
  }

  return { ...query, filter };
};
