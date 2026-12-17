import type { Server } from 'node:http';

import { Body, Inject, Injectable, type INestApplication, Module, Param } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsNumberString } from 'class-validator';
import supertest, { type Response } from 'supertest';
import { EntityManager } from 'typeorm';

// Through `#/`, like everything the conformance application takes from this package: one copy of it, the built one.
import { CrudControllerBase } from '#/base/crud-controller.base.js';
import { CrudServiceBase } from '#/base/crud-service.base.js';
import { JSON_API_MEDIA_TYPE } from '#/constants.js';
import { JsonApiBody } from '#/decorators/json-api-body.decorator.js';
import { JsonApiCollectionQueryParams } from '#/decorators/json-api-collection-query-params.decorator.js';
import { JsonApiController } from '#/decorators/json-api-controller.decorator.js';
import { JsonApiResourceQueryParams } from '#/decorators/json-api-resource-query-params.decorator.js';
import {
  JsonApiAddToManyRelationship,
  JsonApiCreateResource,
  JsonApiDeleteResource,
  JsonApiFetchResource,
  JsonApiFetchResourceCollection,
  JsonApiFetchToManyRelationship,
  JsonApiRemoveToManyRelationship,
  JsonApiReplaceToManyRelationship,
  JsonApiUpdateResource,
} from '#/decorators/json-api-rest-decorators.js';
import {
  getJsonApiCreateDto,
  getJsonApiResourceIdentifierDto,
  getJsonApiUpdateDto,
} from '#/dto/json-api-dto-factory.js';
import { JsonApiQueryParamsDto, JsonApiSingleQueryParamsDto } from '#/dto/json-api-query-params.dto.js';
import { buildToManyRelationshipDtoClass } from '#/dto/json-api.common.js';
import { JsonApiModule } from '#/json-api.module.js';

import {
  Article,
  Category,
  Comment,
  CONFORMANCE_ENTITIES,
  Person,
  seedConformanceData,
  Tag,
} from './conformance-resources.js';
import { createHttpApplication, type HttpAdapterName } from './http-adapters.js';
import { createTestDatabase, type ITestDatabase } from './pglite-data-source.js';

// Validation reads the class of a parameter at runtime. Extending the query DTOs uses them as values, so their import
// cannot become a type-only one, which would turn the validation of the query off without a word.
class CollectionQueryDto extends JsonApiQueryParamsDto {}

class ResourceQueryDto extends JsonApiSingleQueryParamsDto {}

class CreateArticleDto extends getJsonApiCreateDto(Article) {}

class UpdateArticleDto extends getJsonApiUpdateDto(Article) {}

class ArticleTagsDto extends buildToManyRelationshipDtoClass(getJsonApiResourceIdentifierDto(Tag)) {}

class ArticleParametersDto {
  @IsNumberString()
  article!: string;
}

@Injectable()
class ArticlesService extends CrudServiceBase<Article> {
  constructor(@Inject(EntityManager) entityManager: EntityManager) {
    super(entityManager, Article);
  }

  async findAuthor(id: string): Promise<Person | null> {
    const { author } = await this.entityManager.findOneOrFail(Article, {
      where: { id: Number(id) },
      relations: { author: true },
    });

    return author ?? null;
  }
}

@Injectable()
class CommentsService extends CrudServiceBase<Comment> {
  constructor(@Inject(EntityManager) entityManager: EntityManager) {
    super(entityManager, Comment);
  }
}

@Injectable()
class CategoriesService extends CrudServiceBase<Category> {
  constructor(@Inject(EntityManager) entityManager: EntityManager) {
    super(entityManager, Category);
  }
}

/**
 * Every kind of route the decorators offer. The other controllers serve only what the suite reads from them.
 */
@JsonApiController()
class ArticlesController extends CrudControllerBase<Article, ArticlesService> {
  constructor(@Inject(ArticlesService) service: ArticlesService) {
    super(service);
  }

  @JsonApiFetchResourceCollection(Article)
  findAll(@JsonApiCollectionQueryParams(Article) queryParams: CollectionQueryDto): Promise<object> {
    return this.service.findAll({ queryParams });
  }

  @JsonApiFetchResource(Article)
  findOne(
    @Param('article') id: string,
    @JsonApiResourceQueryParams(Article) queryParams: ResourceQueryDto
  ): Promise<object> {
    return this.service.findOne(id, { queryParams });
  }

  @JsonApiCreateResource(Article)
  create(
    @JsonApiBody() body: CreateArticleDto,
    @JsonApiResourceQueryParams(Article) queryParams: ResourceQueryDto
  ): Promise<object> {
    return this.service.create(body, { queryParams });
  }

  @JsonApiUpdateResource(Article)
  update(
    @Param('article') id: string,
    @JsonApiBody() body: UpdateArticleDto,
    @JsonApiResourceQueryParams(Article) queryParams: ResourceQueryDto
  ): Promise<object> {
    return this.service.update(id, body, { queryParams });
  }

  @JsonApiDeleteResource(Article)
  remove(@Param('article') id: string): Promise<object> {
    return this.service.remove(id);
  }

  /**
   * The resource a to-one relationship points at, which may be none.
   */
  @JsonApiFetchResource(Person, { pathSegment: 'articles/:article/author' })
  findAuthor(@Param() { article }: ArticleParametersDto): Promise<object | null> {
    return this.service.findAuthor(article);
  }

  @JsonApiFetchToManyRelationship(Article, 'tags', Tag)
  findTags(@Param('article') id: string): Promise<object> {
    return this.service.fetchToManyRelationship(id, 'tags');
  }

  @JsonApiReplaceToManyRelationship(Article, 'tags', Tag)
  replaceTags(@Param('article') id: string, @Body() { data }: ArticleTagsDto): Promise<void> {
    return this.service.replaceToManyRelationship(id, 'tags', data);
  }

  @JsonApiAddToManyRelationship(Article, 'tags', Tag)
  addTags(@Param('article') id: string, @Body() { data }: ArticleTagsDto): Promise<void> {
    return this.service.addToManyRelationship(id, 'tags', data);
  }

  @JsonApiRemoveToManyRelationship(Article, 'tags', Tag)
  removeTags(@Param('article') id: string, @Body() { data }: ArticleTagsDto): Promise<void> {
    return this.service.removeToManyRelationship(id, 'tags', data);
  }
}

@JsonApiController()
class CommentsController extends CrudControllerBase<Comment, CommentsService> {
  constructor(@Inject(CommentsService) service: CommentsService) {
    super(service);
  }

  @JsonApiFetchResource(Comment)
  findOne(
    @Param('comment') id: string,
    @JsonApiResourceQueryParams(Comment) queryParams: ResourceQueryDto
  ): Promise<object> {
    return this.service.findOne(id, { queryParams });
  }
}

@JsonApiController()
class CategoriesController extends CrudControllerBase<Category, CategoriesService> {
  constructor(@Inject(CategoriesService) service: CategoriesService) {
    super(service);
  }

  @JsonApiFetchResource(Category)
  findOne(
    @Param('category') id: string,
    @JsonApiResourceQueryParams(Category) queryParams: ResourceQueryDto
  ): Promise<object> {
    return this.service.findOne(id, { queryParams });
  }
}

@Module({
  imports: [JsonApiModule],
  controllers: [ArticlesController, CommentsController, CategoriesController],
  providers: [ArticlesService, CommentsService, CategoriesService, { provide: EntityManager, useValue: null }],
})
class ConformanceModule {}

type HttpMethod = 'delete' | 'get' | 'patch' | 'post';

export interface IConformanceRequestOptions {
  /**
   * Defaults to the JSON:API media type alone.
   */
  accept?: string;

  /**
   * Media type of the document, when there is one. Defaults to the JSON:API media type alone.
   */
  contentType?: string;

  /**
   * The `Prefer` header.
   */
  prefer?: string;
}

/**
 * A small API on a real database, served by one of the HTTP adapters. Start it once per suite, and {@link reset} it
 * before each test.
 */
export class ConformanceApi {
  #app?: INestApplication;

  #database?: ITestDatabase;

  constructor(readonly adapter: HttpAdapterName) {}

  async start(): Promise<void> {
    const database = await createTestDatabase(CONFORMANCE_ENTITIES);

    this.#database = database;

    const moduleReference = await Test.createTestingModule({ imports: [ConformanceModule] })
      .overrideProvider(EntityManager)
      .useValue(database.dataSource.manager)
      .compile();

    // Nest logs each failure it answers with a 500, and the suite provokes some on purpose.
    moduleReference.useLogger(false);

    this.#app = await createHttpApplication(moduleReference, this.adapter, { jsonApiBodies: true, nestedQuery: true });

    await this.#app.init();
  }

  async stop(): Promise<void> {
    await this.#app?.close();

    await this.#database?.close();
  }

  /**
   * Puts the data of {@link seedConformanceData} back, whatever the previous test did.
   */
  async reset(): Promise<void> {
    await this.database.clear();

    await seedConformanceData(this.database.dataSource);
  }

  get(url: string, options?: IConformanceRequestOptions): Promise<Response> {
    return this.#send('get', url, undefined, options);
  }

  post(url: string, document: unknown, options?: IConformanceRequestOptions): Promise<Response> {
    return this.#send('post', url, document, options);
  }

  patch(url: string, document: unknown, options?: IConformanceRequestOptions): Promise<Response> {
    return this.#send('patch', url, document, options);
  }

  delete(url: string, document?: unknown, options?: IConformanceRequestOptions): Promise<Response> {
    return this.#send('delete', url, document, options);
  }

  private get database(): ITestDatabase {
    if (!this.#database) {
      throw new Error('Call start() before using the conformance API.');
    }

    return this.#database;
  }

  async #send(
    method: HttpMethod,
    url: string,
    document: unknown,
    { accept = JSON_API_MEDIA_TYPE, contentType = JSON_API_MEDIA_TYPE, prefer }: IConformanceRequestOptions = {}
  ): Promise<Response> {
    const request = supertest(this.#app?.getHttpServer() as Server)
      [method](url)
      .set('Accept', accept);

    if (prefer !== undefined) {
      request.set('Prefer', prefer);
    }

    return document === undefined ? request : request.set('Content-Type', contentType).send(JSON.stringify(document));
  }
}
