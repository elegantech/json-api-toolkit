import { Injectable } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';

import { CrudServiceBase } from '@elegantech/json-api-nestjs-typeorm';

import { Article } from './article.entity.js';

@Injectable()
export class ArticlesService extends CrudServiceBase<Article> {
  constructor(@InjectEntityManager() entityManager: EntityManager) {
    super(entityManager, Article);
  }
}
