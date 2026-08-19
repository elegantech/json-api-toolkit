import { applyDecorators, Controller, type ControllerOptions, UseGuards } from '@nestjs/common';

import { JsonApiIncomingHeadersGuard } from '#/guards/json-api-incoming-headers.guard.js';

export function JsonApiController(): ClassDecorator;

export function JsonApiController(path: string | string[]): ClassDecorator;

export function JsonApiController(options: ControllerOptions): ClassDecorator;

export function JsonApiController(pathOrOptions?: string | string[] | ControllerOptions): ClassDecorator {
  if (pathOrOptions === undefined) {
    return applyDecorators(Controller(), UseGuards(JsonApiIncomingHeadersGuard));
  }

  if (typeof pathOrOptions === 'string' || Array.isArray(pathOrOptions)) {
    return applyDecorators(Controller(pathOrOptions), UseGuards(JsonApiIncomingHeadersGuard));
  }

  return applyDecorators(Controller(pathOrOptions), UseGuards(JsonApiIncomingHeadersGuard));
}
