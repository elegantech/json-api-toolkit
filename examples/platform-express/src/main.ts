import type { NestExpressApplication } from '@nestjs/platform-express';

import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule);

// [!code highlight:5]
app.useBodyParser('json', {
  type: ['application/json', 'application/vnd.api+json'],
});

app.set('query parser', 'extended');

await app.listen(3000);
