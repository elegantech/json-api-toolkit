import type { IJsonApiValidationOptions } from '#/pipes/json-api-validation.pipe.js';

/**
 * Injection token of the resolved {@link IJsonApiModuleOptions}. `JsonApiModule` provides an empty object by default,
 * and `JsonApiModule.forRoot()` overrides it — a dynamic module's provider wins over the one its `@Module` decorator
 * declares for the same token, which is what lets both import styles share a single set of enhancer registrations.
 *
 * `JsonApiModule` is global and exports it, so any provider can inject it — the incoming-headers guard that
 * `@JsonApiController` attaches in the application's own modules among them.
 */
export const JSON_API_MODULE_OPTIONS = 'JSON_API_MODULE_OPTIONS';

/**
 * How routes under `@JsonApiController` negotiate `Accept`.
 *
 * Strict by default: the `Accept` header must name `application/vnd.api+json`, or the request answers `406`. Each
 * option relaxes one case by reading that `Accept` as the JSON:API media type, so the request is served as JSON:API.
 */
export interface IJsonApiNegotiationOptions {
  /**
   * Serves JSON:API to a request that states no preference — no `Accept`, an empty one, or the catch-all wildcard —
   * instead of answering `406`. Defaults to `false`.
   */
  noPreferenceAsJsonApi?: boolean;

  /**
   * Serves JSON:API to a request whose `Accept` is exactly `application/json`, instead of answering `406`. For generic
   * JSON clients and API reference UIs that cannot send the JSON:API media type. Defaults to `false`.
   */
  plainJsonAsJsonApi?: boolean;
}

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

  /**
   * How routes under `@JsonApiController` negotiate `Accept` — see {@link IJsonApiNegotiationOptions}.
   */
  negotiation?: IJsonApiNegotiationOptions;
}
