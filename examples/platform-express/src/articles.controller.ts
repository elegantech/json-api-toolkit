import { CrudControllerBase } from '@elegantech/json-api-nestjs-typeorm';
import {
  JsonApiCollectionQueryParams,
  JsonApiController,
  JsonApiFetchResourceCollection,
} from '@elegantech/json-api-nestjs-typeorm/decorators';
import { JsonApiQueryParamsDto } from '@elegantech/json-api-nestjs-typeorm/dto';

import { Article } from './article.entity.js';
import { ArticlesService } from './articles.service.js';

@JsonApiController('articles') // [!code highlight]
export class ArticlesController extends CrudControllerBase<Article> {
  constructor(service: ArticlesService) {
    super(service);
  }

  @JsonApiFetchResourceCollection(Article) // [!code highlight]
  findAll(
    @JsonApiCollectionQueryParams(Article) query: JsonApiQueryParamsDto
  ) {
    return this.service.findAll({ queryParams: query });
  }
}
