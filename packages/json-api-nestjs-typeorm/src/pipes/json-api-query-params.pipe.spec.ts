import { type ArgumentMetadata, Controller, Get, UnprocessableEntityException } from '@nestjs/common';
import { ApplicationConfig } from '@nestjs/core';
import { OmitType } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { IsObject, IsOptional, IsUUID } from 'class-validator';
import { describe, expect, it } from 'vitest';

import type { IJsonApiModuleOptions } from '#/json-api-module-options.js';

import { JsonApiCollectionQueryParams } from '#/decorators/json-api-collection-query-params.decorator.js';
import { JsonApiQueryParamsDto, JsonApiSingleQueryParamsDto } from '#/dto/json-api-query-params.dto.js';
import { JsonApiHttpException } from '#/errors/json-api-http.exception.js';
import { JsonApiModuleValidationPipe } from '#/pipes/json-api-module-validation.pipe.js';
import {
  JsonApiCollectionQueryParamsPipe,
  JsonApiQueryParamsPipe,
  JsonApiResourceQueryParamsPipe,
} from '#/pipes/json-api-query-params.pipe.js';

class TenantQueryParamsDto extends JsonApiQueryParamsDto {
  @IsOptional()
  @IsUUID()
  tenant?: string;
}

const TENANT = '0b6f8a52-3f3e-4c2a-9d4e-6a2f1c8b7e10';

const query = (metatype?: ArgumentMetadata['metatype']): ArgumentMetadata => ({ type: 'query', metatype });

describe('JsonApiQueryParamsPipe', () => {
  const pipe = new JsonApiQueryParamsPipe(JsonApiQueryParamsDto);

  // `Object` is what TypeScript records for a class imported with `import type`; nothing, for a build without metadata.
  describe.each([
    ['Object', Object],
    ['no class', undefined],
  ])('when the metadata holds %s', (_name, metatype) => {
    it('validates and transforms against the DTO of the decorator', async () => {
      const result = await pipe.transform({ fields: { articles: 'title,body' }, page: { size: '2' } }, query(metatype));

      expect(result).toBeInstanceOf(JsonApiQueryParamsDto);

      expect(result).toMatchObject({ fields: { articles: ['title', 'body'] }, page: { size: 2 } });
    });

    it('refuses a page that is not valid', async () => {
      await expect(pipe.transform({ page: { size: 'abc' } }, query(metatype))).rejects.toBeInstanceOf(
        UnprocessableEntityException
      );
    });

    it('refuses a parameter the DTO does not declare, as one the endpoint does not support', async () => {
      await expect(pipe.transform({ tenant: TENANT }, query(metatype))).rejects.toMatchObject({
        status: 400,
        response: {
          errors: [{ status: '400', code: 'json-api/UNSUPPORTED_QUERY_PARAMETER', source: { parameter: 'tenant' } }],
        },
      });
    });
  });

  it('uses a class the parameter declares, with its own validators', async () => {
    const result = await pipe.transform({ tenant: TENANT }, query(TenantQueryParamsDto));

    expect(result).toBeInstanceOf(TenantQueryParamsDto);

    expect(result).toMatchObject({ tenant: TENANT });
  });

  it('validates a single resource against the DTO it is given', async () => {
    const single = new JsonApiQueryParamsPipe(JsonApiSingleQueryParamsDto);

    await expect(single.transform({ page: { size: '2' } }, query(Object))).rejects.toMatchObject({
      status: 400,
      response: { errors: [{ source: { parameter: 'page' } }] },
    });
  });

  // Nothing else reads the filter when the application does not import `JsonApiModule`.
  describe('without the global pipe of the module', () => {
    it.each([
      ['a collection', new JsonApiCollectionQueryParamsPipe()],
      ['a resource', new JsonApiResourceQueryParamsPipe()],
    ])('reads the filter of %s from the names of the URL', async (_name, decoratorPipe) => {
      const filter = { 'author.name': { ilike: 'jane' } };

      for (const metatype of [Object, undefined, JsonApiSingleQueryParamsDto]) {
        await expect(decoratorPipe.transform({ filter }, query(metatype))).resolves.toMatchObject({
          filter: { author: { name: { $ilike: 'jane' } } },
        });
      }
    });

    it('refuses the old names unless the option accepts them', async () => {
      const filter = { age: { $gte: '18' } };

      await expect(new JsonApiCollectionQueryParamsPipe().transform({ filter }, query(Object))).rejects.toBeInstanceOf(
        JsonApiHttpException
      );

      await expect(
        new JsonApiCollectionQueryParamsPipe({ legacyFilterNames: true }).transform({ filter }, query(Object))
      ).resolves.toMatchObject({ filter });
    });

    it('is created by Nest for a controller that uses the decorator', async () => {
      @Controller('articles')
      class ArticlesController {
        @Get()
        findAll(@JsonApiCollectionQueryParams(Object) queryParams: JsonApiQueryParamsDto): object {
          return queryParams;
        }
      }

      await expect(Test.createTestingModule({ controllers: [ArticlesController] }).compile()).resolves.toBeDefined();
    });
  });
});

/**
 * The pipes of an application that imports `JsonApiModule` once with each of `allOptions`.
 */
const register = (...allOptions: IJsonApiModuleOptions[]): JsonApiModuleValidationPipe[] => {
  const applicationConfig = new ApplicationConfig();

  const pipes = allOptions.map((options) => new JsonApiModuleValidationPipe(options, applicationConfig));

  applicationConfig.useGlobalPipes(...pipes);

  return pipes;
};

/**
 * What a handler gets once every one of `pipes` ran.
 */
const runAll = async (pipes: JsonApiModuleValidationPipe[], filter: object): Promise<unknown> => {
  let value: unknown = { filter };

  for (const registered of pipes) {
    value = await registered.transform(value, query(JsonApiQueryParamsDto));
  }

  return value;
};

describe('JsonApiModuleValidationPipe', () => {
  const pipe = new JsonApiModuleValidationPipe({});

  // `JsonApiModule` and `JsonApiModule.forRoot()` are two modules to Nest, and each registers its pipe.
  describe('when the module is imported twice', () => {
    it('reads the filter once', async () => {
      await expect(runAll(register({}, {}), { age: { gte: '18' } })).resolves.toMatchObject({
        filter: { age: { $gte: '18' } },
      });

      await expect(runAll(register({}, {}), { age: { $gte: '18' } })).rejects.toBeInstanceOf(JsonApiHttpException);
    });

    it.each([
      ['first', [{ legacyFilterNames: true }, {}]],
      ['last', [{}, { legacyFilterNames: true }]],
    ])('accepts the old names when the import that says so is the %s', async (_which, allOptions) => {
      await expect(runAll(register(...allOptions), { age: { $gte: '18' } })).resolves.toMatchObject({
        filter: { age: { $gte: '18' } },
      });
    });
  });

  // A property decorated again loses the constraints it inherits, among them the one that marks the filter.
  class RedecoratedQueryParamsDto extends JsonApiQueryParamsDto {
    @IsOptional()
    @IsObject()
    declare filter?: Record<string, unknown>;
  }

  class UnsortedQueryParamsDto extends OmitType(JsonApiQueryParamsDto, ['sort'] as const) {}

  it.each([
    ['the collection DTO', JsonApiQueryParamsDto],
    ['the resource DTO', JsonApiSingleQueryParamsDto],
    ['a subclass', TenantQueryParamsDto],
    ['a subclass that decorates the filter again', RedecoratedQueryParamsDto],
    ['a class derived with OmitType', UnsortedQueryParamsDto],
  ])('reads the filter of %s', async (_name, metatype) => {
    await expect(pipe.transform({ filter: { age: { gte: '18' } } }, query(metatype))).resolves.toMatchObject({
      filter: { age: { $gte: '18' } },
    });
  });

  it('leaves alone a filter that is not one of JSON:API', async () => {
    class ReportQueryDto {
      @IsObject()
      filter?: object;
    }

    const filter = { age: { gte: '18' } };

    await expect(pipe.transform({ filter }, query(ReportQueryDto))).resolves.toMatchObject({ filter });

    await expect(pipe.transform({ filter }, query())).resolves.toEqual({ filter });

    // The same class, bound to something that is not the query.
    await expect(pipe.transform({ filter }, { type: 'body', metatype: JsonApiQueryParamsDto })).resolves.toMatchObject({
      filter,
    });
  });
});
