import { ConflictException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { JsonApiResourceMetadata, ResourceClass } from '@elegantech/json-api-core';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

const reflector = new Reflector();

/**
 * Resolves the JSON:API resource type for an entity class. Throws if no `@JsonApiResource()` metadata is attached.
 *
 * @since 0.1.0
 */
export const getJsonApiResourceType = <TEntity extends object>(
  entity: ResourceClass<TEntity>
): JsonApiResourceMetadata['resourceType'] => {
  const metadata = reflector.get(JsonApiResource, entity);

  if (!metadata?.resourceType) {
    throw new ConflictException(`Missing @JsonApiResource metadata for ${entity.name}.`);
  }

  return metadata.resourceType;
};

/**
 * Resolves the full metadata object for an entity class, or `undefined` if the decorator was not applied.
 *
 * @since 0.1.0
 */
export const getJsonApiResourceMetadata = <TEntity extends object>(
  entity: ResourceClass<TEntity>
): JsonApiResourceMetadata | undefined => {
  return reflector.get(JsonApiResource, entity);
};
