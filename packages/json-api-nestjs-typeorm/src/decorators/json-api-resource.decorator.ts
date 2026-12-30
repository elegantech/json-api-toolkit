import { Reflector } from '@nestjs/core';

import { type IJsonApiResourceMetadataInput, JsonApiResourceMetadata } from '@elegantech/json-api-core';

// Re-exported for facade parity with the metadata model living in core.
export {
  type IJsonApiResourceMetadataInput,
  JsonApiResourceMetadata,
  type JsonApiResourceType,
} from '@elegantech/json-api-core';

/**
 * Class decorator that attaches JSON:API resource metadata, intended to be applied on TypeORM entities (or any plain
 * resource class).
 *
 * @since 0.1.0
 */
export const JsonApiResource = Reflector.createDecorator<IJsonApiResourceMetadataInput, JsonApiResourceMetadata>({
  key: 'JsonApiResourceMetadata',
  transform: <TResourceType extends string = string>(
    options: IJsonApiResourceMetadataInput<TResourceType>
  ): JsonApiResourceMetadata<TResourceType> => new JsonApiResourceMetadata(options),
});
