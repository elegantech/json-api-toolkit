import type { IJsonApiValidationOptions } from '#/pipes/json-api-validation.pipe.js';

/**
 * Injection token of the resolved {@link IJsonApiModuleOptions}. `JsonApiModule` provides an empty object by default,
 * and `JsonApiModule.forRoot()` overrides it — a dynamic module's provider wins over the one its `@Module` decorator
 * declares for the same token, which is what lets both import styles share a single set of enhancer registrations.
 *
 * `JsonApiModule` is global and exports it, so any provider can inject it — the incoming-headers guard that
 * `@JsonApiController` attaches in the application's own modules among them.
 *
 * @since 0.1.0
 */
export const JSON_API_MODULE_OPTIONS = 'JSON_API_MODULE_OPTIONS';

/**
 * How routes under `@JsonApiController` negotiate `Accept` and the `Content-Type` of a body.
 *
 * Strict by default: the `Accept` header must name `application/vnd.api+json`, or the request answers `406`, and a body
 * must be sent as it, or the request answers `415`. Each option relaxes one case by reading what the client sent as the
 * JSON:API media type, so the request is served as JSON:API.
 *
 * @since 0.1.0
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

  /**
   * Reads the JSON:API media type as if it had no `charset`, in `Content-Type` and in `Accept`, instead of answering
   * `415` or `406`. For clients whose HTTP library adds `charset=utf-8` to a JSON body on its own. The specification
   * allows no parameter other than `ext` and `profile`, so an application does not conform while this is on. Defaults
   * to `false`.
   *
   * @since 0.9.0
   */
  ignoreCharset?: boolean;
}

/**
 * What an application can configure when importing `JsonApiModule.forRoot()`.
 *
 * Deliberately narrow: an option belongs here only once something reads it at request time. Values consumed while
 * classes are being decorated — the page size baked into the generated OpenAPI parameters, for one — cannot be
 * configured this way, because decoration runs long before any module is instantiated. Offering them here would produce
 * a setting that appears to work and silently does not.
 *
 * @since 0.1.0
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

  /**
   * Also accepts `filter` parameters with the names of earlier versions: `filter[age][$gte]`, `filter[author][name]`
   * and `filter[$or][0][…]` next to `filter[age][gte]`, `filter[author.name]` and `filter[or][0][…]`, even in one
   * request. For an application whose clients move to the new names one at a time; the specification does not allow the
   * old ones, so it does not conform while this is on. Defaults to `false`, which answers `400` to them, and will be
   * removed in 1.0.
   *
   * While it is on, the last brackets are an operator whenever they name one: `filter[author][in]` compares `author`,
   * and a field called `in` is written `filter[author.in]`.
   *
   * @since 0.4.0
   */
  legacyFilterNames?: boolean;

  /**
   * Serves the relationships of a resource whether or not its `fields[TYPE]` names them, as earlier versions did: a
   * fieldset then leaves out attributes only. For an application with clients already released that send a fieldset and
   * read relationships it does not name; the specification counts relationships among the fields, so it does not
   * conform while this is on. Defaults to `false`, and will be removed in 1.0.
   *
   * @since 0.7.0
   */
  legacySparseFieldsets?: boolean;
}
