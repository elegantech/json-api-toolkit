import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE, ApplicationConfig } from '@nestjs/core';

import { JsonApiAllExceptionsFilter } from '#/filters/json-api-all-exceptions.filter.js';
import { JsonApiBadRequestExceptionFilter } from '#/filters/json-api-bad-request-exception.filter.js';
import { JsonApiEntityNotFoundExceptionFilter } from '#/filters/json-api-entity-not-found-exception.filter.js';
import { JsonApiNotFoundExceptionFilter } from '#/filters/json-api-not-found-exception.filter.js';
import { JsonApiUnprocessableEntityExceptionFilter } from '#/filters/json-api-unprocessable-entity-exception.filter.js';
import { JsonApiInterceptor } from '#/interceptors/json-api.interceptor.js';
import { type IJsonApiModuleOptions, JSON_API_MODULE_OPTIONS } from '#/json-api-module-options.js';
import { JsonApiModuleValidationPipe } from '#/pipes/json-api-module-validation.pipe.js';

/**
 * Plugs the JSON:API request/response pipeline into a Nest application.
 *
 * Registers a global `ValidationPipe` that emits JSON:API error envelopes, the response interceptor that wraps domain
 * payloads with the canonical envelope, the type-specific exception filters that convert
 * `UnprocessableEntityException`, `BadRequestException`, and TypeORM `EntityNotFoundError` into JSON:API errors, and a
 * catch-all filter that converts everything else (plain `HttpException`s, unknown errors → 500) into the same
 * envelope.
 *
 * Apps consume the module by importing it once at the root — `JsonApiModule` as-is for the defaults, or
 * `JsonApiModule.forRoot({ … })` to configure it. Both register exactly the same enhancers: the options travel through
 * a token the decorator gives a default value and `forRoot` overrides, rather than through a second set of providers.
 *
 * Global, and exporting that token: the incoming-headers guard `@JsonApiController` attaches is instantiated in the
 * application's own modules, and reads the negotiation options from there.
 *
 * @since 0.1.0
 */
@Global()
@Module({
  providers: [
    // The default, overridden by `forRoot`. Keeping it here is what makes the plain import work unchanged.
    { provide: JSON_API_MODULE_OPTIONS, useValue: {} satisfies IJsonApiModuleOptions },
    {
      provide: APP_PIPE,
      useFactory: (options: IJsonApiModuleOptions, applicationConfig: ApplicationConfig): JsonApiModuleValidationPipe =>
        new JsonApiModuleValidationPipe(options, applicationConfig),
      inject: [JSON_API_MODULE_OPTIONS, ApplicationConfig],
    },
    { provide: APP_INTERCEPTOR, useClass: JsonApiInterceptor },
    // Catch-all — registered FIRST: Nest consults global filters in reverse
    // registration order, so the last registered matching filter wins. Putting
    // the catch-all first makes the type-specific filters below take
    // precedence; it then only handles what they don't (unknown errors → 500,
    // plain HttpExceptions, and already-formed JSON:API envelopes passed
    // through).
    { provide: APP_FILTER, useClass: JsonApiAllExceptionsFilter },
    { provide: APP_FILTER, useClass: JsonApiUnprocessableEntityExceptionFilter },
    { provide: APP_FILTER, useClass: JsonApiBadRequestExceptionFilter },
    { provide: APP_FILTER, useClass: JsonApiEntityNotFoundExceptionFilter },
    // 405-aware 404s: route-level NotFoundExceptions where the path exists
    // under other methods become 405 + Allow (RFC 9110) — Nest has no native
    // 405 handling.
    { provide: APP_FILTER, useClass: JsonApiNotFoundExceptionFilter },
  ],
  exports: [JSON_API_MODULE_OPTIONS],
})
export class JsonApiModule {
  /**
   * The configured form of the same module. Only the options provider differs — every enhancer comes from the `@Module`
   * decorator either way, so there is no second global pipe, interceptor or filter to reason about.
   */
  static forRoot(options: IJsonApiModuleOptions = {}): DynamicModule {
    return {
      module: JsonApiModule,
      providers: [{ provide: JSON_API_MODULE_OPTIONS, useValue: options }],
    };
  }
}
