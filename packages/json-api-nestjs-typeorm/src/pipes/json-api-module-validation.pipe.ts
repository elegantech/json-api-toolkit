import type { ArgumentMetadata } from '@nestjs/common';
import type { ApplicationConfig } from '@nestjs/core';

import type { IJsonApiModuleOptions } from '#/json-api-module-options.js';

import { JsonApiValidationPipe } from '#/pipes/json-api-validation.pipe.js';

import { hasJsonApiFilter, readQueryFilter } from './read-query-filter.js';

/**
 * The global pipe `JsonApiModule` registers: `JsonApiValidationPipe` with the options of the module, which first reads
 * the `filter` of a query from the names of the URL.
 *
 * That is why it is a class of its own. An application may add more `JsonApiValidationPipe`s, and none of them may read
 * a `filter` that has already been read.
 *
 * @internal
 */
export class JsonApiModuleValidationPipe extends JsonApiValidationPipe {
  readonly #options: IJsonApiModuleOptions;

  readonly #applicationConfig: ApplicationConfig | undefined;

  constructor(options: IJsonApiModuleOptions, applicationConfig?: ApplicationConfig) {
    super(options.validation);

    this.#options = options;

    this.#applicationConfig = applicationConfig;
  }

  /**
   * The global pipes of this class, in the order Nest runs them. There is one for each way the application imports the
   * module: `JsonApiModule` and `JsonApiModule.forRoot()` are two modules to Nest.
   */
  static registeredIn(applicationConfig: ApplicationConfig | undefined): JsonApiModuleValidationPipe[] {
    return (applicationConfig?.getGlobalPipes() ?? []).filter((pipe) => pipe instanceof JsonApiModuleValidationPipe);
  }

  /**
   * Whether any of `pipes` was given `legacyFilterNames`. The plain import has no options, so it does not turn off what
   * `forRoot()` turned on.
   */
  static acceptLegacyFilterNames(pipes: readonly JsonApiModuleValidationPipe[]): boolean {
    return pipes.some((pipe) => pipe.#options.legacyFilterNames === true);
  }

  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    return super.transform(this.#readFilter(value, metadata), metadata);
  }

  /**
   * Any of the registered pipes decides for all: the first one would drop what the next has to refuse.
   */
  protected override shouldRefuseUnknownMembers(): boolean {
    return this.#registered().some((pipe) => pipe.refusesUnknownMembers);
  }

  #registered(): JsonApiModuleValidationPipe[] {
    const registered = JsonApiModuleValidationPipe.registeredIn(this.#applicationConfig);

    return registered.length > 0 ? registered : [this];
  }

  /**
   * Only the first of the registered pipes reads the filter.
   */
  #readFilter(value: unknown, { type, metatype }: ArgumentMetadata): unknown {
    const pipes = this.#registered();

    if (pipes[0] !== this || type !== 'query' || metatype === undefined || !hasJsonApiFilter(metatype)) {
      return value;
    }

    return readQueryFilter(value, JsonApiModuleValidationPipe.acceptLegacyFilterNames(pipes));
  }
}
