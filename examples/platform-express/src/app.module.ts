import { Module } from '@nestjs/common';

import { JsonApiModule } from '@elegantech/json-api-nestjs-typeorm';

import { ArticlesController } from './articles.controller.js';
import { ArticlesService } from './articles.service.js';

@Module({
  imports: [
    JsonApiModule, // [!code highlight]
    // TypeOrmModule.forRoot(...),
  ],
  controllers: [ArticlesController],
  providers: [ArticlesService],
})
export class AppModule {}
