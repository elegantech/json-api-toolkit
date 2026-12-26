import {
  Column,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { JsonApiResource } from '@elegantech/json-api-nestjs-typeorm/decorators';

import { Author } from './author.entity.js';

@Entity()
@JsonApiResource({ resourceType: 'articles' }) // [!code highlight]
export class Article {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @Column('varchar')
  title?: string;

  @ManyToOne(() => Author)
  author?: Author;
}
