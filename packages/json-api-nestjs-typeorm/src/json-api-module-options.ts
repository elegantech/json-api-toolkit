import type { IJsonApiValidationOptions } from '#/pipes/json-api-validation.pipe.js';

/**
 * Injection token of the resolved {@link IJsonApiModuleOptions}. `JsonApiModule` provides an empty object by default,
 * and `JsonApiModule.forRoot()` overrides it — a dynamic module's provider wins over the one its `@Module` decorator
 * declares for the same token, which is what lets both import styles share a single set of enhancer registrations.
 *
 * Injectable on its own where a provider needs to read the configuration.
 */
export const JSON_API_MODULE_OPTIONS = 'JSON_API_MODULE_OPTIONS';

/**
 * What an application can configure when importing `JsonApiModule.forRoot()`.
 *
 * Deliberately narrow: an option belongs here only once something reads it at request time. Values consumed while
 * classes are being decorated — the page size baked into the generated OpenAPI parameters, for one — cannot be
 * configured this way, because decoration runs long before any module is instantiated. Offering them here would produce
 * a setting that appears to work and silently does not.
 */
export interface IJsonApiModuleOptions {
  /**
   * Options for the global validation pipe: the status its error envelope carries, whether the validated value replaces
   * the request value, and any `ValidationPipeOptions` on top.
   *
   * The pipe has always accepted these; until now the module registered it with `useClass`, so nothing could reach
   * them.
   */
  validation?: IJsonApiValidationOptions;
}
