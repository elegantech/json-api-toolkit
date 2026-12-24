import type { Server } from 'node:http';

import { Inject, Injectable, type INestApplication, Module, Query, type Type, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsObject, IsOptional } from 'class-validator';
import supertest, { type Response } from 'supertest';
import { EntityManager, type FindOptionsWhere } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IJsonApiModuleOptions } from '#/json-api-module-options.js';

// Through `#/`, like the resources they serve: one copy of the package, the built one.
import { CrudServiceBase } from '#/base/crud-service.base.js';
import { JSON_API_MEDIA_TYPE } from '#/constants.js';
import { JsonApiCollectionQueryParams } from '#/decorators/json-api-collection-query-params.decorator.js';
import { JsonApiController } from '#/decorators/json-api-controller.decorator.js';
import { JsonApiFetchResourceCollection } from '#/decorators/json-api-rest-decorators.js';
import { JsonApiQueryParamsDto } from '#/dto/json-api-query-params.dto.js';
import { JsonApiModule } from '#/json-api.module.js';
import { assertRequiredFilters } from '#/utils/assert-required-filters.js';
import { jsonApiQuery } from '@elegantech/json-api-testing/toolkit';

import {
  ANA,
  Article,
  BEN,
  CONFORMANCE_ENTITIES,
  NOBODY,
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

/**
 * Lists only what Ana wrote, whatever the client filters.
 */
@Injectable()
class ArticlesOfAnaService extends CrudServiceBase<Article> {
  constructor(@Inject(EntityManager) entityManager: EntityManager) {
    super(entityManager, Article);
  }

  protected override collectionScope(): FindOptionsWhere<Article> {
    return { author: { id: ANA } };
  }
}

// Declared here, so the metadata of each parameter holds it and the global pipe sees it.
class ArticleQueryParamsDto extends JsonApiQueryParamsDto {}

/**
 * A query of the application, whose `filter` nothing marks as a JSON:API one.
 */
class OwnQueryParamsDto {
  @IsOptional()
  @IsObject()
  filter?: Record<string, unknown>;
}

@JsonApiController()
class ArticlesController {
  constructor(
    @Inject(ArticlesService) private readonly articles: ArticlesService,
    @Inject(ArticlesOfAnaService) private readonly articlesOfAna: ArticlesOfAnaService
  ) {}

  @JsonApiFetchResourceCollection(Article)
  findAll(@JsonApiCollectionQueryParams(Article) queryParams: ArticleQueryParamsDto): Promise<object> {
    return this.articles.findAll({ queryParams });
  }

  /**
   * Validated by the global pipe alone.
   */
  @JsonApiFetchResourceCollection(Article, { pathSegment: 'undecorated' })
  findUndecorated(@Query() queryParams: ArticleQueryParamsDto): Promise<object> {
    return this.articles.findAll({ queryParams });
  }

  /**
   * Its metadata holds `Object`, as for a class imported as a type, so only the pipe of the decorator reads it.
   */
  @JsonApiFetchResourceCollection(Article, { pathSegment: 'without-class' })
  findWithoutClass(
    @JsonApiCollectionQueryParams(Article) queryParams: Readonly<ArticleQueryParamsDto>
  ): Promise<object> {
    return this.articles.findAll({ queryParams });
  }

  /**
   * The global pipe does not know its filter, so only the pipe of the decorator reads it.
   */
  @JsonApiFetchResourceCollection(Article, { pathSegment: 'own-class' })
  findWithOwnClass(@JsonApiCollectionQueryParams(Article) { filter }: OwnQueryParamsDto): Promise<object> {
    return this.articles.findAll({ queryParams: { ...(filter !== undefined && { filter }) } });
  }

  @JsonApiFetchResourceCollection(Article, { pathSegment: 'of-ana' })
  findOfAna(@JsonApiCollectionQueryParams(Article) queryParams: ArticleQueryParamsDto): Promise<object> {
    return this.articlesOfAna.findAll({ queryParams });
  }

  @JsonApiFetchResourceCollection(Article, { pathSegment: 'of-one-author' })
  findOfOneAuthor(@JsonApiCollectionQueryParams(Article) queryParams: ArticleQueryParamsDto): Promise<object> {
    const { 'author.id': id } = assertRequiredFilters(queryParams.filter, ['author.id']);

    return this.articles.findAll({ queryParams, scope: { author: { id } } });
  }
}

@Module({
  controllers: [ArticlesController],
  providers: [ArticlesService, ArticlesOfAnaService, { provide: EntityManager, useValue: null }],
})
class ArticlesModule {}

/**
 * Imports the module again, without the options the root gave it.
 */
@Module({ imports: [JsonApiModule] })
class FeatureModule {}

/**
 * The routes that serve every article, one for each way the filter is read.
 */
const PATHS = ['articles', 'undecorated', 'without-class', 'own-class'];

const TITLES: Record<string, string> = { 1: 'Ulysses', 2: 'Dubliners', 3: 'Exiles' };

describe('filter parameters over HTTP', () => {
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
  const serve = (
    adapter: HttpAdapterName,
    options: IJsonApiModuleOptions,
    configure?: (application: INestApplication) => void,
    features: Type[] = []
  ) => {
    let application: INestApplication | undefined;

    beforeAll(async () => {
      const moduleReference = await Test.createTestingModule({
        imports: [JsonApiModule.forRoot(options), ArticlesModule, ...features],
      })
        .overrideProvider(EntityManager)
        .useValue(database.dataSource.manager)
        .compile();

      application = await createHttpApplication(moduleReference, adapter, { nestedQuery: true });

      configure?.(application);

      await application.init();
    });

    afterAll(() => application?.close());

    const get = (url: string): Promise<Response> =>
      supertest(application?.getHttpServer() as Server)
        .get(url)
        .set('Accept', JSON_API_MEDIA_TYPE);

    return {
      get,
      /**
       * The titles a filter lets through, once the request answered `200`.
       */
      titles: async (url: string): Promise<string[]> => {
        const { status, body } = await get(url);

        expect(body.errors).toBeUndefined();

        expect(status).toBe(200);

        return (body.data as { id: string }[]).map(({ id }) => TITLES[id] ?? id).toSorted();
      },
      /**
       * The parameter and detail of each error, once the request answered `status`.
       */
      refusal: async (url: string, expectedStatus = 400): Promise<{ parameter?: string; detail?: string }[]> => {
        const { status, body } = await get(url);

        expect(status).toBe(expectedStatus);

        return (body.errors as { detail?: string; source?: { parameter?: string } }[]).map(({ detail, source }) => ({
          ...(source?.parameter !== undefined && { parameter: source.parameter }),
          ...(detail !== undefined && { detail }),
        }));
      },
    };
  };

  for (const adapter of HTTP_ADAPTERS) {
    describe.skipIf(adapterUnavailable(adapter))(`on ${adapter}`, () => {
      const NEW_NAMES: [url: string, titles: string[]][] = [
        [`filter[author.id]=${ANA}`, ['Exiles', 'Ulysses']],
        ['filter[createdAt][gte]=2020-01-01', ['Dubliners', 'Exiles', 'Ulysses']],
        ['filter[createdAt][lt]=2020-01-01', []],
        ['filter[title][ilike]=ul', ['Ulysses']],
        ['filter[views][gte]=5&filter[views][lt]=20', ['Exiles', 'Ulysses']],
        [`filter[author.id][in]=${ANA},${BEN}`, ['Exiles', 'Ulysses']],
        [`filter[author.id][in][]=${ANA}&filter[author.id][in][]=${BEN}`, ['Exiles', 'Ulysses']],
        ['filter[author.id][isnull]=true', ['Dubliners']],
        ['filter[or][0][title]=Dubliners&filter[or][1][author.name][ilike]=AN', ['Dubliners', 'Exiles', 'Ulysses']],
        [
          'filter[or][0][title]=Dubliners&filter[or][1][author.name]=Ana&filter[or][1][title]=Exiles',
          ['Dubliners', 'Exiles'],
        ],
        // What is outside the groups holds in each of them.
        ['filter[title]=Ulysses&filter[or][0][title]=Exiles', []],
        [`filter[author.id]=${ANA}&filter[or][0][title]=Dubliners&filter[or][1][title]=Exiles`, ['Exiles']],
        [
          'filter[views][gte]=5&filter[views][lt]=20&filter[or][0][views][between]=10,40&filter[or][1][title]=Dubliners',
          ['Exiles', 'Ulysses'],
        ],
        // Encoded, as `URLSearchParams` and most clients send them.
        ['filter%5Bor%5D%5B0%5D%5Bauthor.name%5D%5Bilike%5D=an', ['Exiles', 'Ulysses']],
      ];

      const OLD_NAMES: [url: string, titles: string[], rightNames: string[]][] = [
        [`filter[author][id]=${ANA}`, ['Exiles', 'Ulysses'], ['filter[author.id]']],
        ['filter[views][$between]=20,40', ['Dubliners'], ['filter[views][between]']],
        ['filter[title][$in]=Ulysses,Dubliners', ['Dubliners', 'Ulysses'], ['filter[title][in]']],
        [`filter[author][id][$in]=${ANA},${BEN}`, ['Exiles', 'Ulysses'], ['filter[author.id][in]']],
        [
          'filter[$or][0][title]=Dubliners&filter[$or][1][author][name][$ilike]=an&filter[$or][1][title]=Exiles',
          ['Dubliners', 'Exiles'],
          ['filter[or][0][title]', 'filter[or][1][author.name][ilike]', 'filter[or][1][title]'],
        ],
      ];

      // A group only holds conditions. One that got past the names would reach TypeORM as a property nobody has, a 500, or
      // be ignored under a relation, which answers every article.
      const NESTED_GROUPS = [
        'filter[or][0][or][0][title]=Exiles',
        'filter[author][or][0][name]=Ana',
        'filter[$or][0][$or][0][title]=Exiles',
        'filter[author][$or][0][name]=Ana',
      ];

      describe('by default', () => {
        const api = serve(adapter, {});

        it.each(NEW_NAMES)('serves %s', async (query, expected) => {
          for (const path of PATHS) {
            await expect(api.titles(`/${path}?${query}`)).resolves.toEqual(expected);
          }
        });

        it.each(OLD_NAMES)('answers 400 to %s, with the right spelling', async (query, _titles, rightNames) => {
          for (const path of PATHS) {
            const errors = await api.refusal(`/${path}?${query}`);

            expect(errors.map(({ parameter }) => parameter)).toEqual(
              query.split('&').map((parameter) => parameter.split('=')[0])
            );

            expect(errors.map(({ detail }) => detail)).toEqual(
              rightNames.map((name) => expect.stringContaining(`"${name}"`))
            );
          }
        });

        it.each(NESTED_GROUPS)('answers 400 to %s', async (query) => {
          for (const path of PATHS) {
            expect(await api.refusal(`/${path}?${query}`)).toHaveLength(1);
          }
        });

        it('serves what jsonApiQuery writes', async () => {
          const query = jsonApiQuery({
            filter: {
              $or: [{ title: 'Dubliners' }, { author: { name: { $ilike: 'an' } }, title: { $in: ['Exiles'] } }],
            },
          });

          await expect(api.titles(`/articles${query}`)).resolves.toEqual(['Dubliners', 'Exiles']);
        });

        // Past 20 of them, `qs` hands over an object keyed by index instead of an array.
        it('serves more groups, and longer lists, than qs puts in an array', async () => {
          const names = [...Array.from({ length: 24 }, (_, index) => `None ${index}`), 'Exiles'];

          const groups = names.map((name, index) => `filter[or][${index}][title]=${name}`).join('&');

          await expect(api.titles(`/articles?${groups}`)).resolves.toEqual(['Exiles']);

          const list = names.map((name) => `filter[title][in][]=${name}`).join('&');

          await expect(api.titles(`/articles?${list}`)).resolves.toEqual(['Exiles']);
        });

        it('names the parameter as the URL does when a value or a field is wrong', async () => {
          expect(await api.refusal('/articles?filter[author.id][in]=nope', 422)).toMatchObject([
            { parameter: 'filter[author.id][in]' },
          ]);

          expect(await api.refusal('/articles?filter[author.nothing]=x')).toMatchObject([
            { parameter: 'filter[author.nothing]' },
          ]);

          expect(await api.refusal('/articles?filter[author]=x')).toMatchObject([
            { parameter: 'filter[author]', detail: expect.stringContaining('filter[author.id]') },
          ]);
        });

        // The validation pipe drops these names, and the request would answer every article.
        it.each(['author.constructor', 'author.prototype', 'prototype'])(
          'does not ignore a filter by %s',
          async (path) => {
            for (const route of ['articles', 'undecorated', 'without-class']) {
              expect(await api.refusal(`/${route}?filter[${path}]=x`)).toMatchObject([
                { parameter: `filter[${path}]` },
              ]);
            }
          }
        );

        it('answers 400 to a path long enough to overflow the stack', async () => {
          const path = Array.from({ length: 5000 }, () => 'a').join('.');

          for (const route of PATHS) {
            expect(await api.refusal(`/${route}?filter[${path}]=x`)).toMatchObject([
              { detail: expect.stringContaining('up to 20 names') },
            ]);
          }
        });

        it('still answers 422 to a filter that names no field', async () => {
          expect(await api.refusal('/articles?filter=x', 422)).not.toHaveLength(0);
        });
      });

      describe('with legacyFilterNames', () => {
        const api = serve(adapter, { legacyFilterNames: true });

        it.each([...NEW_NAMES, ...OLD_NAMES.map(([query, titles]) => [query, titles] as const)])(
          'serves %s',
          async (query, expected) => {
            for (const path of PATHS) {
              await expect(api.titles(`/${path}?${query}`)).resolves.toEqual(expected);
            }
          }
        );

        it.each(NESTED_GROUPS)('answers 400 to %s', async (query) => {
          for (const path of PATHS) {
            expect(await api.refusal(`/${path}?${query}`)).toHaveLength(1);
          }
        });

        it.each([
          [`filter[author][id]=${ANA}&filter[title][ilike]=ul`, ['Ulysses']],
          [`filter[author.id]=${ANA}&filter[author][name][$ilike]=an&filter[title][$in]=Exiles`, ['Exiles']],
          ['filter[views][$gte]=5&filter[views][lt]=20', ['Exiles', 'Ulysses']],
          ['filter[$or][0][title]=Dubliners&filter[or][0][title]=Exiles', ['Dubliners', 'Exiles']],
          ['filter[$or][0][title]=Dubliners&filter[$or][1][author.name][ilike]=an', ['Dubliners', 'Exiles', 'Ulysses']],
        ])('serves both forms in %s', async (query, expected) => {
          await expect(api.titles(`/articles?${query}`)).resolves.toEqual(expected);
        });
      });

      // The scope and the required filters are what keeps a caller to its rows, so they are checked in every form.
      describe.each([
        ['by default', {}, 'filter[or]', 'filter[author.name]', 'filter[author.id]'],
        [
          'with legacyFilterNames, new names',
          { legacyFilterNames: true },
          'filter[or]',
          'filter[author.name]',
          'filter[author.id]',
        ],
        [
          'with legacyFilterNames, old names',
          { legacyFilterNames: true },
          'filter[$or]',
          'filter[author][name]',
          'filter[author][id]',
        ],
      ])('bounded collections %s', (_name, options, or, authorName, authorId) => {
        const api = serve(adapter, options);

        it('keeps collectionScope() in every group', async () => {
          const groups = `${or}[0][title]=Dubliners&${or}[1][title]=Exiles&${or}[2][views][gte]=0`;

          await expect(api.titles(`/articles?${groups}`)).resolves.toEqual(['Dubliners', 'Exiles', 'Ulysses']);

          await expect(api.titles(`/of-ana?${groups}`)).resolves.toEqual(['Exiles', 'Ulysses']);
        });

        it('keeps collectionScope() next to a condition on the same relation', async () => {
          await expect(api.titles(`/of-ana?${authorName}=Ana&filter[title]=Exiles`)).resolves.toEqual(['Exiles']);

          await expect(api.titles(`/of-ana?${authorId}=${BEN}`)).resolves.toEqual([]);
        });

        it('takes a required filter that names one value', async () => {
          await expect(api.titles(`/of-one-author?${authorId}=${ANA}`)).resolves.toEqual(['Exiles', 'Ulysses']);

          await expect(api.titles(`/of-one-author?${authorId}=${NOBODY}`)).resolves.toEqual([]);
        });

        it.each([
          ['missing', ''],
          ['only in a group', `${or}[0]${authorId.slice('filter'.length)}=${ANA}`],
          ['with an operator that may match several', `${authorId}[in]=${ANA}`],
        ])('refuses a required filter that is %s', async (_what, query) => {
          expect(await api.refusal(`/of-one-author?${query}`)).toEqual([
            { parameter: 'filter[author.id]', detail: expect.stringContaining('`filter[author.id]`') },
          ]);
        });
      });

      describe.each([
        ['by default', {}, NEW_NAMES],
        [
          'with legacyFilterNames',
          { legacyFilterNames: true },
          [...NEW_NAMES, ...OLD_NAMES.map(([query, titles]): [string, string[]] => [query, titles])],
        ],
      ])('when another module imports JsonApiModule again, %s', (_name, options, names) => {
        const api = serve(adapter, options, undefined, [FeatureModule]);

        it.each(names)('serves %s', async (query, expected) => {
          for (const path of PATHS) {
            await expect(api.titles(`/${path}?${query}`)).resolves.toEqual(expected);
          }
        });
      });

      // Both create a new query, so nothing on it could tell that its filter was already read.
      describe('between other global pipes of the application', () => {
        const api = serve(adapter, {}, (application) => {
          application.useGlobalPipes(new ValidationPipe({ transform: true }), new ValidationPipe());
        });

        it('reads the filter once', async () => {
          await expect(api.titles('/articles?filter[author.name][ilike]=an')).resolves.toEqual(['Exiles', 'Ulysses']);

          expect(await api.refusal('/articles?filter[views][$gte]=20')).toHaveLength(1);
        });
      });
    });
  }
});
