import type { ArgumentMetadata, Type } from '@nestjs/common';

import { JsonApiValidationPipe } from '#/pipes/json-api-validation.pipe.js';

/**
 * The pipe behind `@JsonApiCollectionQueryParams` and `@JsonApiResourceQueryParams`.
 *
 * Validation takes the class of the parameter from the metadata TypeScript emits. A class imported with `import type`
 * leaves `Object` there, and a build that emits no metadata leaves nothing: either way the query would reach the
 * handler neither validated nor transformed. In both cases the DTO of the decorator is used instead. A class the
 * parameter does declare, such as a subclass with validators of its own, is used as is.
 */
export class JsonApiQueryParamsPipe extends JsonApiValidationPipe {
  readonly #defaultType: Type<object>;

  constructor(defaultType: Type<object>) {
    super({ transform: true });

    this.#defaultType = defaultType;
  }

  override transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const declared = metadata.metatype;

    const metatype = declared === undefined || declared === Object ? this.#defaultType : declared;

    return super.transform(value, { ...metadata, metatype });
  }
}
