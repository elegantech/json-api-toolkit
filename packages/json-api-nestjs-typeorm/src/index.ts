/**
 * Core barrel — only the symbols every JSON:API consumer needs at the top of the file. Everything else lives in folder
 * sub-barrels addressed as `@elegantech/json-api-nestjs-typeorm/<folder>`.
 *
 * What's in here:
 *
 * - `JsonApiModule` — registered once in each app's `AppModule`.
 * - `CrudServiceBase`, `CrudControllerBase` — extended by every CRUD module's service / controller.
 * - `JSON_API_MEDIA_TYPE`, `DEFAULT_PAGE_SIZE` — constants referenced at request-shape boundaries (Accept / Content-Type
 *   checks, default pagination).
 *
 * Where everything else lives (each is addressable as `@elegantech/json-api-nestjs-typeorm/<folder>`):
 *
 * | Sub-barrel      | Contents                                                                                                                                                       |
 * | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
 * | `/decorators`   | every `@JsonApi*` decorator (resource, controller, body, REST verbs, query params, raw response, helper), `@Produces`                                          |
 * | `/dto`          | DTO factory (`getJsonApiCreateDto`, `getJsonApiUpdateDto`, `getJsonApiResourceObjectDto`), `JsonApiResourceIdentifierDto`, page / query DTOs, factory builders |
 * | `/entity`       | standalone TypeORM introspection helpers (`isTypeOrmEntityClass`, column / relation metadata) — no base class                                                  |
 * | `/types`        | `ResourceClass`, `ClassType`, `JsonApiResponse`, `EntityResource`, legacy body types, …                                                                        |
 * | `/utils`        | `Nested`, `NestedArray`, `normalizeLegacyBody`, `buildMeta`, `buildOpenEndedPageMeta`, `mapToJsonApiErrors`, `assertResolvableId`, `assertRequiredFilters`, …  |
 * | `/errors`       | `JsonApiHttpException`, `formatErrorChain`, `JSON_API_SERVER_ERROR_REPORTER` + `IJsonApiError`, `IJsonApiErrorsResponse`, `IJsonApiErrorSource`                |
 * | `/filters`      | the five exception filters registered globally by `JsonApiModule`                                                                                              |
 * | `/guards`       | `JsonApiIncomingHeadersGuard`, `ProducesGuard`                                                                                                                 |
 * | `/interceptors` | `JsonApiInterceptor`                                                                                                                                           |
 * | `/pipes`        | `JsonApiValidationPipe`                                                                                                                                        |
 * | `/query`        | `buildFindManyOptions`, `buildFindOneOptions`, `scopeWhere`, `andScopes`, `RowScope`                                                                           |
 * | `/validators`   | `IncludesJsonApiMediaType`, `includesJsonApiMediaType`                                                                                                         |
 */

// --- Module wiring ---
export { JsonApiModule } from './json-api.module.js';

export {
  type IJsonApiModuleOptions,
  type IJsonApiNegotiationOptions,
  JSON_API_MODULE_OPTIONS,
} from './json-api-module-options.js';

// --- Constants used at request shape boundaries ---
export { DEFAULT_PAGE_SIZE, JSON_API_MEDIA_TYPE } from './constants.js';

// --- CRUD bases ---
export * from './base/index.js';
