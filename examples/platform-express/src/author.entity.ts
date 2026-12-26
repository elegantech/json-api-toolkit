import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

import { JsonApiResource } from '@elegantech/json-api-nestjs-typeorm/decorators';

@Entity()
@JsonApiResource({ resourceType: 'authors' })
export class Author {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @Column('varchar')
  name?: string;
}
