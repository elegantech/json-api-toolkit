import type { ArgumentsHost } from '@nestjs/common';

/**
 * Injection token of the optional hook {@link JsonApiAllExceptionsFilter} calls once per server error (`status >= 500`),
 * after logging it and before the JSON:API envelope goes out. The 4xx paths — including the structural
 * `EntityNotFoundError → 404` mapping — never reach it.
 *
 * Why the catch-all filter is the place for this: Nest runs only the first filter whose `@Catch` matches, so it is the
 * one point that knows both the final status and that mapping. A reporter wired anywhere else would see neither.
 *
 * Provide it from a `@Global()` module: global filters are instantiated inside `JsonApiModule`'s injector, so a
 * provider scoped to a feature module is not visible to them. With no provider the filter behaves exactly as before —
 * which is what keeps this package free of any error-tracking dependency while still giving the application a seam for
 * one.
 *
 * @since 0.1.0
 */
export const JSON_API_SERVER_ERROR_REPORTER = 'JSON_API_SERVER_ERROR_REPORTER';

/**
 * The hook itself. `host` is handed over untouched so an implementation can derive whatever its telemetry needs (the
 * request, the authenticated user, headers) without this package taking a position on any of it.
 *
 * Called synchronously while the response is being formed: an implementation that does real I/O should not block on it,
 * and must not throw — a reporter that fails would replace the error the client was about to receive.
 *
 * @since 0.1.0
 */
export interface IJsonApiServerErrorReporter {
  report(exception: unknown, status: number, host: ArgumentsHost): void;
}
