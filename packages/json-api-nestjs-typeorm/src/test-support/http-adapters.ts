import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NestNodeApplication } from '@nestjs/platform-node';
import type { TestingModule } from '@nestjs/testing';

import qs from 'qs';

import { JSON_API_MEDIA_TYPE } from '../constants.js';
import { nestOlderThan } from './nest-version.js';

/**
 * The HTTP adapters this package supports, by the name their `getType()` reports.
 */
export const HTTP_ADAPTERS = ['express', 'node'] as const;

export type HttpAdapterName = (typeof HTTP_ADAPTERS)[number];

/**
 * Whether the suite cannot run on `adapter`: `@nestjs/platform-node` exists from Nest 12.3 on, so the Nest 11 legs of
 * CI do not install it. Pairs with `describe.skipIf`.
 */
export const adapterUnavailable = (adapter: HttpAdapterName): boolean => adapter === 'node' && nestOlderThan(12);

/**
 * What an application of this package sets up when it bootstraps; each defaults to off, as on a bare application.
 */
export interface IHttpApplicationOptions {
  /**
   * Parses `application/vnd.api+json` bodies as JSON too.
   */
  jsonApiBodies?: boolean;

  /**
   * Nests bracketed query parameters (`page[number]`) with `qs`.
   */
  nestedQuery?: boolean;
}

const JSON_BODY_MEDIA_TYPES = ['application/json', JSON_API_MEDIA_TYPE];

const createExpressApplication = (
  moduleReference: TestingModule,
  { jsonApiBodies, nestedQuery }: IHttpApplicationOptions
): INestApplication => {
  const application = moduleReference.createNestApplication<NestExpressApplication>();

  if (jsonApiBodies === true) {
    application.useBodyParser('json', { type: JSON_BODY_MEDIA_TYPES });
  }

  if (nestedQuery === true) {
    application.set('query parser', 'extended');
  }

  return application;
};

const createNodeApplication = async (
  moduleReference: TestingModule,
  { jsonApiBodies, nestedQuery }: IHttpApplicationOptions
): Promise<INestApplication> => {
  // Loaded on demand, so a suite that never asks for it still runs where it is not installed.
  const { NodeAdapter } = await import('@nestjs/platform-node');

  const adapter = new NodeAdapter(nestedQuery === true ? { querystringParser: (query) => qs.parse(query) } : {});

  const application = moduleReference.createNestApplication<NestNodeApplication>(adapter);

  if (jsonApiBodies === true) {
    application.useBodyParser('json', { type: JSON_BODY_MEDIA_TYPES });
  }

  return application;
};

/**
 * Creates the application on `adapter`, set up as `options` describe, and not yet initialized.
 */
export const createHttpApplication = async (
  moduleReference: TestingModule,
  adapter: HttpAdapterName,
  options: IHttpApplicationOptions = {}
): Promise<INestApplication> =>
  adapter === 'express'
    ? createExpressApplication(moduleReference, options)
    : createNodeApplication(moduleReference, options);
