import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';

import { JSON_API_PRODUCES_METADATA } from '#/constants.js';
import { ProducesGuard } from '#/guards/produces.guard.js';

/**
 * Declares the media type a controller or handler produces when it does not serve JSON:API resources — an OpenAPI
 * document, a file, a plain-text probe.
 *
 * - `JsonApiInterceptor` passes its response through untouched, even when the client asks for `application/vnd.api+json`.
 * - `JsonApiIncomingHeadersGuard` stands aside, so such a route can live under `@JsonApiController` too.
 * - `ProducesGuard` answers `406` when the request's `Accept` does not admit `mediaType`.
 *
 * @since 0.1.0
 */
export const Produces = (mediaType: string): ClassDecorator & MethodDecorator =>
  applyDecorators(SetMetadata(JSON_API_PRODUCES_METADATA, mediaType), UseGuards(ProducesGuard));
