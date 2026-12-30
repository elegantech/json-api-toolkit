import { Body } from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiExtraModels, getSchemaPath } from '@nestjs/swagger';

import type { ClassType } from '@elegantech/json-api-core';

import { JSON_API_BODY_METADATA_KEY, JSON_API_EXTRA_MODELS_KEY, JSON_API_MEDIA_TYPE } from '#/constants.js';

/**
 * Replaces `@Body()` while overriding the JSON:API request body schema in Swagger and exposing the bound DTO via
 * reflection metadata so downstream decorators / interceptors can introspect the body shape.
 *
 * @since 0.1.0
 */
export const JsonApiBody = <TBody>(dto?: ClassType<TBody>, description?: string): ParameterDecorator => {
  return (target, propertyKey, parameterIndex) => {
    Body()(target, propertyKey, parameterIndex);

    if (propertyKey === undefined) {
      return;
    }

    const paramTypes = Reflect.getMetadata('design:paramtypes', target, propertyKey) as unknown[] | undefined;

    const inferred = dto ?? paramTypes?.[parameterIndex];

    if (typeof inferred !== 'function') {
      return;
    }

    const descriptor =
      Object.getOwnPropertyDescriptor(target, propertyKey) ??
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target) ?? {}, propertyKey);

    if (!descriptor) {
      return;
    }

    const handler: unknown = descriptor.value;

    if (typeof handler !== 'function') {
      return;
    }

    // Walk the prototype chain to surface any JSON_API_EXTRA_MODELS_KEY the
    // DTO factory attached to the write document. Falls back to registering the
    // inferred DTO alone when the document carries no extra models.
    let current: ClassType<unknown> | null = inferred as ClassType<unknown>;

    let extraModels: ClassType<unknown>[] | undefined;

    while (current && !extraModels) {
      extraModels = (current as unknown as Record<string, unknown>)[JSON_API_EXTRA_MODELS_KEY] as
        | ClassType<unknown>[]
        | undefined;

      current = Object.getPrototypeOf(current) as ClassType<unknown> | null;
    }

    if (extraModels && extraModels.length > 0) {
      ApiExtraModels(...extraModels)(target, propertyKey, descriptor);
    } else {
      ApiExtraModels(inferred)(target, propertyKey, descriptor);
    }

    ApiConsumes(JSON_API_MEDIA_TYPE)(target, propertyKey, descriptor);

    ApiBody({
      required: true,
      type: inferred,
      description:
        description ??
        'JSON:API [Resource Object](https://jsonapi.org/format/#document-resource-objects) for the request.',
      schema: { $ref: getSchemaPath(inferred) },
    })(target, propertyKey, descriptor);

    Reflect.defineMetadata(JSON_API_BODY_METADATA_KEY, { type: inferred }, handler);
  };
};
