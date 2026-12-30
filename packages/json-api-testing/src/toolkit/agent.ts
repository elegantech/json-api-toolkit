/**
 * Supertest convenience wrapper presetting JSON:API headers.
 *
 * This module imports `supertest` (an OPTIONAL peer dependency) statically, so it ships behind its own export path —
 * `@elegantech/json-api-testing/supertest` — and is deliberately NOT re-exported from the `/toolkit` barrel: consumers
 * who do not install supertest can keep using every other entry.
 */

import request, { type Test } from 'supertest';

import { JSON_API_MEDIA_TYPE } from '@elegantech/json-api-core';

import { jsonApiQuery, type JsonApiQuery } from './query.js';

/**
 * Anything supertest accepts as a target: an `http.Server`, a request listener (e.g. an Express app) or a URL.
 *
 * @since 0.1.0
 */
export type JsonApiAgentTarget = Parameters<typeof request>[0];

/**
 * Per-agent defaults applied to every request.
 *
 * @since 0.1.0
 */
export interface JsonApiAgentDefaults {
  /**
   * Extra headers, applied after the JSON:API presets (so they can override `Accept`/`Content-Type`).
   */
  headers?: Record<string, string>;

  /**
   * Bearer token; sets `Authorization: Bearer <token>` after `headers`, so it wins over an explicit one.
   */
  bearer?: string;
}

/**
 * JSON:API-flavoured supertest agent returned by {@link jsonApiAgent}.
 *
 * @since 0.1.0
 */
export interface JsonApiAgent {
  /**
   * GET with `Accept: application/vnd.api+json` preset; `options.query` is serialized with {@link jsonApiQuery}.
   */
  get(url: string, options?: { query?: JsonApiQuery }): Test;

  /**
   * POST with `Accept` and `Content-Type` preset to the JSON:API media type, sending `document` as the body.
   */
  post(url: string, document: object): Test;

  /**
   * PATCH with `Accept` and `Content-Type` preset to the JSON:API media type, sending `document` as the body.
   */
  patch(url: string, document: object): Test;

  /**
   * DELETE with `Accept: application/vnd.api+json` preset.
   */
  delete(url: string): Test;

  /**
   * Derives a new agent for the same target, merging `headers` and overriding `bearer`.
   */
  with(overrides: JsonApiAgentDefaults): JsonApiAgent;
}

/**
 * Creates a supertest wrapper that presets JSON:API content negotiation headers on every request.
 *
 * @since 0.1.0
 */
export const jsonApiAgent = (server: JsonApiAgentTarget, defaults: JsonApiAgentDefaults = {}): JsonApiAgent => {
  const decorate = (test: Test, presets: Record<string, string>): Test => {
    let decorated = test;

    for (const [name, value] of Object.entries({ ...presets, ...defaults.headers })) {
      decorated = decorated.set(name, value);
    }

    if (defaults.bearer !== undefined) {
      decorated = decorated.set('Authorization', `Bearer ${defaults.bearer}`);
    }

    return decorated;
  };

  const documentPresets = { Accept: JSON_API_MEDIA_TYPE, 'Content-Type': JSON_API_MEDIA_TYPE };

  return {
    get(url, options) {
      return decorate(request(server).get(`${url}${jsonApiQuery(options?.query ?? {})}`), {
        Accept: JSON_API_MEDIA_TYPE,
      });
    },

    post(url, document) {
      return decorate(request(server).post(url), documentPresets).send(document);
    },

    patch(url, document) {
      return decorate(request(server).patch(url), documentPresets).send(document);
    },

    delete(url) {
      return decorate(request(server).delete(url), { Accept: JSON_API_MEDIA_TYPE });
    },

    with(overrides) {
      return jsonApiAgent(server, {
        ...defaults,
        ...overrides,
        headers: { ...defaults.headers, ...overrides.headers },
      });
    },
  };
};
