import type { Type } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';

import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';

export interface IHttpRequestInput {
  method?: string;

  /**
   * Lowercase names, as Node hands them over.
   */
  headers?: Record<string, string>;

  body?: unknown;

  /**
   * As the HTTP adapter parses it.
   */
  query?: Record<string, unknown>;
}

/**
 * A request carrying what the guards and the interceptor read. Content negotiation goes through the `accepts` package,
 * which looks at `headers` only, so it negotiates exactly as it would at runtime.
 */
export const buildHttpRequest = ({
  method = 'GET',
  headers = {},
  body,
  query = {},
}: IHttpRequestInput = {}): IncomingMessage => ({ method, headers, query, body }) as unknown as IncomingMessage;

/**
 * An HTTP `ExecutionContext` for a guard, without booting an application. `controller` and `handler` are what the
 * guard's `Reflector` reads route metadata from.
 */
export const buildHttpContext = (
  input: IHttpRequestInput,
  controller: Type,
  handler: (...arguments_: never[]) => unknown
): { context: ExecutionContextHost; request: IncomingMessage } => {
  const request = buildHttpRequest(input);

  return { context: new ExecutionContextHost([request, {}], controller, handler), request };
};
