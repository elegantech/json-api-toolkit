import type { Server } from 'node:http';

import { Inject, Injectable, type INestApplication, Module, Param, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import supertest, { type Response } from 'supertest';
import { EntityManager } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { JsonApiSingleQueryParamsDto } from '#/dto/json-api-query-params.dto.js';
import type { IJsonApiModuleOptions } from '#/json-api-module-options.js';

// Through `#/`, like the resources they serve: one copy of the package, the built one.
import { CrudServiceBase } from '#/base/crud-service.base.js';
import { JSON_API_MEDIA_TYPE } from '#/constants.js';
import { JsonApiController } from '#/decorators/json-api-controller.decorator.js';
import { JsonApiResourceQueryParams } from '#/decorators/json-api-resource-query-params.decorator.js';
import { JsonApiFetchResource } from '#/decorators/json-api-rest-decorators.js';
import { JsonApiModule } from '#/json-api.module.js';

import {
  ANA,
  Article,
  Category,
  CONFORMANCE_ENTITIES,
  seedConformanceData,
} from './test-support/conformance-resources.js';
import {
  adapterUnavailable,
  createHttpApplication,
  HTTP_ADAPTERS,
  type HttpAdapterName,
} from './test-support/http-adapters.js';
import { createTestDatabase, type ITestDatabase } from './test-support/pglite-data-source.js';

@Injectable()
class ArticlesService extends CrudServiceBase<Article> {
  constructor(@Inject(EntityManager) entityManager: EntityManager) {
    super(entityManager, Article);
  }
}

@JsonApiController()
class ArticlesController {
  constructor(@Inject(ArticlesService) private readonly articles: ArticlesService) {}

  @JsonApiFetchResource(Article)
  findOne(
    @Param('article') id: string,
    @JsonApiResourceQueryParams(Article) queryParams: JsonApiSingleQueryParamsDto
  ): Promise<object> {
    return this.articles.findOne(id, { queryParams });
  }
}

@Injectable()
class CategoriesService extends CrudServiceBase<Category> {
  constructor(@Inject(EntityManager) entityManager: EntityManager) {
    super(entityManager, Category);
  }
}

@JsonApiController()
class CategoriesController {
  constructor(@Inject(CategoriesService) private readonly categories: CategoriesService) {}

  @JsonApiFetchResource(Category)
  findOne(
    @Param('category') id: string,
    @JsonApiResourceQueryParams(Category) queryParams: JsonApiSingleQueryParamsDto
  ): Promise<object> {
    return this.categories.findOne(id, { queryParams });
  }
}

@Module({
  controllers: [ArticlesController, CategoriesController],
  providers: [ArticlesService, CategoriesService, { provide: EntityManager, useValue: null }],
})
class ResourcesModule {}

/**
 * Imports the module again, without the options the root gave it.
 */
@Module({ imports: [JsonApiModule] })
class FeatureModule {}

/**
 * A fieldset for the article and another for its author, neither of which names a relationship.
 */
const URL = '/articles/1?include=author.avatar&fields[articles]=title&fields[people]=name';

describe('sparse fieldsets over HTTP', () => {
  let database: ITestDatabase;

  // Every test only reads, so they share the data.
  beforeAll(async () => {
    database = await createTestDatabase(CONFORMANCE_ENTITIES);

    await seedConformanceData(database.dataSource);
  });

  afterAll(() => database.close());

  /**
   * Starts the application before the tests of the block it is called in.
   */
  const serve = (adapter: HttpAdapterName, options: IJsonApiModuleOptions, features: Type[] = []) => {
    let application: INestApplication | undefined;

    beforeAll(async () => {
      const moduleReference = await Test.createTestingModule({
        imports: [JsonApiModule.forRoot(options), ResourcesModule, ...features],
      })
        .overrideProvider(EntityManager)
        .useValue(database.dataSource.manager)
        .compile();

      application = await createHttpApplication(moduleReference, adapter, { nestedQuery: true });

      await application.init();
    });

    afterAll(() => application?.close());

    return {
      get: (url: string): Promise<Response> =>
        supertest(application?.getHttpServer() as Server)
          .get(url)
          .set('Accept', JSON_API_MEDIA_TYPE),
    };
  };

  for (const adapter of HTTP_ADAPTERS) {
    describe.skipIf(adapterUnavailable(adapter))(`on ${adapter}`, () => {
      describe('by default', () => {
        const api = serve(adapter, {});

        it('leaves out the relationships a fieldset does not name', async () => {
          const { body } = await api.get(URL);

          expect(body.data).toEqual({ type: 'articles', id: '1', attributes: { title: 'Ulysses' } });

          expect(body.included[0]).toEqual({ type: 'people', id: ANA, attributes: { name: 'Ana' } });
        });

        // The query selects the named columns only, and the foreign key with them.
        it('serves the linkage of a relationship the fieldset names, loaded or not', async () => {
          const child = await api.get('/categories/2?fields[categories]=name,parent');

          expect(child.body.data).toEqual({
            type: 'categories',
            id: '2',
            attributes: { name: 'Novels' },
            relationships: { parent: { data: { type: 'categories', id: '1' } } },
          });

          const root = await api.get('/categories/1?fields[categories]=parent');

          expect(root.body.data).toEqual({ type: 'categories', id: '1', relationships: { parent: { data: null } } });
        });
      });

      describe.each<[name: string, features: Type[]]>([
        ['with legacySparseFieldsets', []],
        ['with legacySparseFieldsets, next to a module that imports JsonApiModule again', [FeatureModule]],
      ])('%s', (_name, features) => {
        const api = serve(adapter, { legacySparseFieldsets: true }, features);

        it('serves the relationships a fieldset does not name', async () => {
          const { body } = await api.get(URL);

          expect(body.data.relationships).toMatchObject({ author: { data: { type: 'people', id: ANA } } });

          expect(body.included[0].relationships).toEqual({ avatar: { data: { type: 'images', id: '1' } } });
        });

        it('still leaves out the attributes it does not name', async () => {
          const { body } = await api.get(URL);

          expect(body.data.attributes).toEqual({ title: 'Ulysses' });

          expect(body.included[0].attributes).toEqual({ name: 'Ana' });
        });
      });
    });
  }
});
