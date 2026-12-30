import {
  registerDecorator,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidationOptions,
  type ValidatorConstraintInterface,
} from 'class-validator';

import { includesJsonApiMediaType, JSON_API_MEDIA_TYPE } from '@elegantech/json-api-core';

// Facade parity: the pure predicate lives in @elegantech/json-api-core.
export { includesJsonApiMediaType } from '@elegantech/json-api-core';

/**
 * @since 0.1.0
 */
@ValidatorConstraint({ async: false, name: 'includesJsonApiMediaType' })
export class IncludesJsonApiMediaTypeConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, _arguments_: ValidationArguments): boolean {
    if (Array.isArray(value)) {
      return includesJsonApiMediaType(value.join(','));
    }

    if (typeof value === 'string') {
      return includesJsonApiMediaType(value);
    }

    return false;
  }

  defaultMessage(arguments_: ValidationArguments): string {
    return `'${arguments_.property}' must include '${JSON_API_MEDIA_TYPE}' media type`;
  }
}

/**
 * @since 0.1.0
 */
export function IncludesJsonApiMediaType(validationOptions: ValidationOptions = {}): PropertyDecorator {
  return (target, propertyKey) => {
    registerDecorator({
      target: target.constructor,
      propertyName: String(propertyKey),
      options: validationOptions,
      constraints: [],
      validator: IncludesJsonApiMediaTypeConstraint,
    });
  };
}
