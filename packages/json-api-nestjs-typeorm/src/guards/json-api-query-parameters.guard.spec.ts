import { Get, HttpException, Query } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants.js';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum.js';
import { describe, expect, it } from 'vitest';

import { buildHttpContext } from '../test-support/http-context.js';
import {
  JsonApiQueryParametersGuard,
  QUERY_ARGUMENT_KIND,
  ROUTE_ARGUMENTS_METADATA,
} from './json-api-query-parameters.guard.js';

class ResourceController {
  @Get('none')
  readsNone(): object {
    return {};
  }

  @Get('named')
  readsNamed(@Query('forceDelete') _forceDelete: string, @Query('dryRun') _dryRun: string): object {
    return {};
  }

  @Get('whole')
  readsWhole(@Query() _query: Record<string, unknown>): object {
    return {};
  }
}

const run = (handler: (...arguments_: never[]) => unknown, query: Record<string, unknown>): boolean =>
  new JsonApiQueryParametersGuard().canActivate(buildHttpContext({ query }, ResourceController, handler).context);

const refusalOf = (handler: (...arguments_: never[]) => unknown, query: Record<string, unknown>): HttpException => {
  try {
    run(handler, query);
  } catch (error) {
    if (error instanceof HttpException) {
      return error;
    }

    throw error;
  }

  throw new Error('Expected the guard to refuse the request.');
};

describe('JsonApiQueryParametersGuard', () => {
  // The guard names them itself, so that it imports nothing from inside `@nestjs/common`.
  it('reads the arguments of a handler where NestJS keeps them', () => {
    expect(ROUTE_ARGUMENTS_METADATA).toBe(ROUTE_ARGS_METADATA);

    expect(QUERY_ARGUMENT_KIND).toBe(RouteParamtypes.QUERY);
  });

  it('admits a request with no query, whatever the handler reads', () => {
    for (const handler of [
      ResourceController.prototype.readsNone,
      ResourceController.prototype.readsNamed,
      ResourceController.prototype.readsWhole,
    ]) {
      expect(run(handler, {})).toBe(true);
    }
  });

  it('refuses with 400 every parameter of a handler that reads no query, one error for each', () => {
    const error = refusalOf(ResourceController.prototype.readsNone, { include: 'tags', page: { size: '2' } });

    expect(error.getStatus()).toBe(400);

    expect(error.getResponse()).toMatchObject({
      errors: [
        { status: '400', code: 'json-api/UNSUPPORTED_QUERY_PARAMETER', source: { parameter: 'include' } },
        { status: '400', code: 'json-api/UNSUPPORTED_QUERY_PARAMETER', source: { parameter: 'page' } },
      ],
    });
  });

  it('admits the parameters a handler reads by name, and refuses the others', () => {
    expect(run(ResourceController.prototype.readsNamed, { forceDelete: 'true', dryRun: '1' })).toBe(true);

    const error = refusalOf(ResourceController.prototype.readsNamed, { forceDelete: 'true', sort: 'title' });

    expect(error.getResponse()).toMatchObject({ errors: [{ source: { parameter: 'sort' } }] });
  });

  it('leaves a handler that takes the whole query to its validation', () => {
    expect(run(ResourceController.prototype.readsWhole, { anything: '1' })).toBe(true);
  });
});
