# Entry points

The package root exports what every application needs:

- `JsonApiModule`, with `IJsonApiModuleOptions` and `JSON_API_MODULE_OPTIONS`.
- `CrudServiceBase` and `CrudControllerBase`.
- `JSON_API_MEDIA_TYPE` and `DEFAULT_PAGE_SIZE`.

Everything else has an entry point of its own:

| Entry | What you get |
| --- | --- |
| `@elegantech/json-api-nestjs-typeorm/base` | `CrudServiceBase`, `CrudControllerBase` and the types of their options. |
| `@elegantech/json-api-nestjs-typeorm/decorators` | Every `@JsonApi*` decorator (resource, field, controller, body, routes, query params, raw body and response) and `@Produces`. |
| `@elegantech/json-api-nestjs-typeorm/dto` | The document factory (`getJsonApiCreateDto`, `getJsonApiUpdateDto`, `getJsonApiResourceObjectDto`), `JsonApiResourceIdentifierDto`, the page and query DTOs. |
| `@elegantech/json-api-nestjs-typeorm/entity` | TypeORM introspection on its own (`isTypeOrmEntityClass`, column and relation metadata), with no base class. |
| `@elegantech/json-api-nestjs-typeorm/errors` | `JsonApiHttpException`, `JSON_API_ERROR_CODES`, `formatErrorChain`, `JSON_API_SERVER_ERROR_REPORTER` and the error types. |
| `@elegantech/json-api-nestjs-typeorm/filters` | The five exception filters `JsonApiModule` registers globally. |
| `@elegantech/json-api-nestjs-typeorm/guards` | `JsonApiIncomingHeadersGuard`, `JsonApiQueryParametersGuard`, `ProducesGuard`. |
| `@elegantech/json-api-nestjs-typeorm/interceptors` | `JsonApiInterceptor`. |
| `@elegantech/json-api-nestjs-typeorm/pipes` | `JsonApiValidationPipe`. |
| `@elegantech/json-api-nestjs-typeorm/query` | `buildFindManyOptions`, `buildFindOneOptions`, `scopeWhere`, `andScopes`, `RowScope`. |
| `@elegantech/json-api-nestjs-typeorm/types` | `ResourceClass`, `ClassType`, `JsonApiResponse`, `EntityResource`, … |
| `@elegantech/json-api-nestjs-typeorm/utils` | `buildMeta`, `buildOpenEndedPageMeta`, `mapToJsonApiErrors`, `assertResolvableId`, `assertRequiredFilters`, `readSingleFilterValue`, `resolveErrorMediaType`, … |
| `@elegantech/json-api-nestjs-typeorm/validators` | `IncludesJsonApiMediaType`, `includesJsonApiMediaType`. |

## How the package is built

The layers inside the package, and the decisions behind them, are in its [ARCHITECTURE.md](https://github.com/elegantech/json-api-toolkit/blob/main/packages/json-api-nestjs-typeorm/ARCHITECTURE.md). It is written for whoever changes the package, not for whoever uses it.
