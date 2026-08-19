import type { Reflector } from '@nestjs/core';
import type { DataSource } from 'typeorm';
import type { RelationMetadata } from 'typeorm/metadata/RelationMetadata.js';

import { UnprocessableEntityException } from '@nestjs/common';

import type {
  ClassType,
  IJsonApiError,
  IJsonApiResourceData,
  IJsonApiResourceRelationshipData,
  ILegacyResourceBody,
  JsonApiResourceMetadata,
} from '@elegantech/json-api-core';

import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

interface INormalizedJsonApiBody {
  data: IJsonApiResourceData;
}

const isRelationIdentifier = (value: unknown): value is string | number =>
  typeof value === 'string' || typeof value === 'number';

const resolveRelatedResourceType = (reflector: Reflector, relation: RelationMetadata): string => {
  const target = relation.inverseEntityMetadata.target;

  if (typeof target !== 'function') {
    return relation.propertyName;
  }

  const metadata = reflector.get(JsonApiResource, target);

  return metadata?.resourceType ?? relation.propertyName;
};

const toIdentifier = (relatedType: string, identifier: string | number): IJsonApiResourceRelationshipData => ({
  type: relatedType,
  id: String(identifier),
});

const fail = (detail: string, field: string, status = 422): never => {
  const error: IJsonApiError = {
    status: String(status),
    code: 'LegacyBodyNormalization',
    title: 'Invalid legacy body',
    detail,
    source: { pointer: `/data/${field}` },
  };

  throw new UnprocessableEntityException({ errors: [error] });
};

/**
 * Converts a legacy (v0-style) request body — `{ data: { id?, ...flatAttrs, rel: id | ids[] | null } }` — into the
 * canonical JSON:API shape consumed by the base service.
 *
 * - Properties listed as TypeORM relations become `relationships` linkage objects. To-one accepts a scalar id or `null`;
 *   to-many accepts an array of ids.
 * - Every other property becomes part of `attributes`.
 * - Nested relation payloads (objects) are rejected — those callers must use the canonical JSON:API request shape.
 *
 * Throws an `UnprocessableEntityException` for malformed relation values.
 */
export const normalizeLegacyBody = <TEntity extends object>(
  body: ILegacyResourceBody,
  entityClass: ClassType<TEntity>,
  dataSource: DataSource,
  reflector: Reflector
): INormalizedJsonApiBody => {
  const metadata: JsonApiResourceMetadata | undefined = reflector.get(JsonApiResource, entityClass);

  if (!metadata) {
    throw new Error(`Missing @JsonApiResource() decorator on ${entityClass.name}.`);
  }

  const ormMetadata = dataSource.getMetadata(entityClass);

  const relationMap = new Map<string, RelationMetadata>();

  for (const relation of ormMetadata.relations) {
    relationMap.set(relation.propertyName, relation);
  }

  const attributes: Record<string, unknown> = {};

  const relationships: Record<
    string,
    { data: IJsonApiResourceRelationshipData | IJsonApiResourceRelationshipData[] | null }
  > = {};

  for (const [key, value] of Object.entries(body.data)) {
    if (key === 'id') {
      continue;
    }

    const relation = relationMap.get(key);

    if (!relation) {
      attributes[key] = value;

      continue;
    }

    const relatedType = resolveRelatedResourceType(reflector, relation);

    if (value === null) {
      relationships[key] = { data: null };

      continue;
    }

    if (Array.isArray(value)) {
      const identifiers: IJsonApiResourceRelationshipData[] = [];

      for (const item of value) {
        if (!isRelationIdentifier(item)) {
          fail(`Relation "${key}" expects an array of ids.`, key);
        }

        identifiers.push(toIdentifier(relatedType, item));
      }

      relationships[key] = { data: identifiers };

      continue;
    }

    if (isRelationIdentifier(value)) {
      relationships[key] = { data: toIdentifier(relatedType, value) };

      continue;
    }

    fail(
      `Relation "${key}" requires a scalar id, an array of ids, or null — nested payloads must use the canonical JSON:API body.`,
      key
    );
  }

  const data: IJsonApiResourceData = {
    type: metadata.resourceType,
    id: '',
    attributes,
  };

  if (body.data.id !== undefined && body.data.id !== null) {
    data.id = String(body.data.id);
  }

  if (Object.keys(relationships).length > 0) {
    data.relationships = relationships;
  }

  return { data };
};
