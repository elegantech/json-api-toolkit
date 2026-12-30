import { type ArgumentMetadata, Inject, Injectable, Optional, type Type } from '@nestjs/common';
import { ApplicationConfig } from '@nestjs/core';

import { JsonApiQueryParamsDto, JsonApiSingleQueryParamsDto } from '#/dto/json-api-query-params.dto.js';
import { type IJsonApiModuleOptions, JSON_API_MODULE_OPTIONS } from '#/json-api-module-options.js';
import { JsonApiModuleValidationPipe } from '#/pipes/json-api-module-validation.pipe.js';
import { JsonApiValidationPipe } from '#/pipes/json-api-validation.pipe.js';

import { hasJsonApiFilter, readQueryFilter } from './read-query-filter.js';

/**
 * The pipe behind `@JsonApiCollectionQueryParams` and `@JsonApiResourceQueryParams`.
 *
 * Validation takes the class of the parameter from the metadata TypeScript emits. A class imported with `import type`
 * leaves `Object` there, and a build that emits no metadata leaves nothing: either way the query would reach the
 * handler neither validated nor transformed. In both cases the DTO of the decorator is used instead. A class the
 * parameter does declare, such as a subclass with validators of its own, is used as is.
 *
 * It also reads the `filter` from the names of the URL when the global pipe of `JsonApiModule`, which runs first, did
 * not: it cannot tell that a query is a JSON:API one when the parameter has no class, or has one whose `filter` is not
 * marked with `@IsJsonApiFilter()`, and an application may not import the module.
 *
 * @internal
 */
export class JsonApiQueryParamsPipe extends JsonApiValidationPipe {
  readonly #defaultType: Type<object>;

  readonly #options: IJsonApiModuleOptions | undefined;

  readonly #applicationConfig: ApplicationConfig | undefined;

  constructor(defaultType: Type<object>, options?: IJsonApiModuleOptions, applicationConfig?: ApplicationConfig) {
    super({ transform: true });

    this.#defaultType = defaultType;

    this.#options = options;

    this.#applicationConfig = applicationConfig;
  }

  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const declared = metadata.metatype;

    const isDeclared = declared !== undefined && declared !== Object;

    const resolved: ArgumentMetadata = { ...metadata, metatype: isDeclared ? declared : this.#defaultType };

    const modulePipes = JsonApiModuleValidationPipe.registeredIn(this.#applicationConfig);

    const isFilterRead = modulePipes.length > 0 && isDeclared && hasJsonApiFilter(declared);

    const legacyNames =
      this.#options?.legacyFilterNames === true || JsonApiModuleValidationPipe.acceptLegacyFilterNames(modulePipes);

    return super.transform(isFilterRead ? value : readQueryFilter(value, legacyNames), resolved);
  }
}

// The decorators name these classes instead of creating the pipe, so that Nest injects the options of the module.
// Both dependencies are optional: a controller can be used without `JsonApiModule`, and gets the defaults.

/**
 * @internal
 */
@Injectable()
export class JsonApiCollectionQueryParamsPipe extends JsonApiQueryParamsPipe {
  constructor(
    @Optional() @Inject(JSON_API_MODULE_OPTIONS) options?: IJsonApiModuleOptions,
    @Optional() @Inject(ApplicationConfig) applicationConfig?: ApplicationConfig
  ) {
    super(JsonApiQueryParamsDto, options, applicationConfig);
  }
}

/**
 * @internal
 */
@Injectable()
export class JsonApiResourceQueryParamsPipe extends JsonApiQueryParamsPipe {
  constructor(
    @Optional() @Inject(JSON_API_MODULE_OPTIONS) options?: IJsonApiModuleOptions,
    @Optional() @Inject(ApplicationConfig) applicationConfig?: ApplicationConfig
  ) {
    super(JsonApiSingleQueryParamsDto, options, applicationConfig);
  }
}
