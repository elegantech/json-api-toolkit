import 'reflect-metadata';
import { HttpException, HttpStatus, type ModuleMetadata } from '@nestjs/common';
import { ApplicationConfig } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { Column } from 'typeorm';
import { describe, expect, it } from 'vitest';

import type { IJsonApiModuleOptions } from './json-api-module-options.js';
import type { JsonApiValidationPipe } from './pipes/json-api-validation.pipe.js';

import { JsonApiResource } from './decorators/json-api-resource.decorator.js';
import { getJsonApiUpdateDto } from './dto/json-api-dto-factory.js';
import { JsonApiModule } from './json-api.module.js';

@JsonApiResource({ resourceType: 'knobs' })
class Knob {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;
}

class UpdateKnobDto extends getJsonApiUpdateDto(Knob) {}

// A body carrying a member the document does not declare — the pipe's refusal is
// what carries the configured status.
const rejectedBody = {
  data: { type: 'knobs', id: '0192f0c2-0000-7000-8000-000000000001', attributes: { nope: 1 } },
};

const globalPipesOf = (moduleRef: TestingModule): JsonApiValidationPipe[] =>
  moduleRef.get(ApplicationConfig, { strict: false }).getGlobalPipes() as JsonApiValidationPipe[];

/**
 * Compiles the module the given way and asks the registered global pipe to validate, returning the `status` member of
 * the first error — the observable proof that the options travelled from the module to the pipe.
 *
 * Note what `errorStatus` governs: the status **inside** the JSON:API error objects. The HTTP status of a validation
 * failure is always 422, because the pipe's exception factory builds an `UnprocessableEntityException` regardless.
 */
const statusFromModule = async (imported: NonNullable<ModuleMetadata['imports']>): Promise<string> => {
  const moduleRef = await Test.createTestingModule({ imports: imported }).compile();

  await moduleRef.init();

  // Enhancers declared through `APP_*` are registered under generated tokens (which is how five APP_FILTERs
  // coexist), so they are reached through ApplicationConfig rather than by their token.
  const [pipe] = globalPipesOf(moduleRef);

  try {
    await pipe.transform(rejectedBody, { type: 'body', metatype: UpdateKnobDto });

    return '(accepted)';
  } catch (error) {
    if (!(error instanceof HttpException)) {
      return '(not an HttpException)';
    }

    const { errors } = error.getResponse() as { errors: { status?: string }[] };

    return errors[0]?.status ?? '(no status)';
  }
};

describe('JsonApiModule', () => {
  it('keeps the defaults when imported plainly', async () => {
    expect(await statusFromModule([JsonApiModule])).toBe('422');
  });

  it('keeps the defaults when configured with nothing', async () => {
    expect(await statusFromModule([JsonApiModule.forRoot()])).toBe('422');
  });

  it('carries forRoot options through to the global validation pipe', async () => {
    const options: IJsonApiModuleOptions = { validation: { errorStatus: HttpStatus.BAD_REQUEST } };

    expect(await statusFromModule([JsonApiModule.forRoot(options)])).toBe('400');
  });

  // Two modules to Nest, hence two pipes: the one with no options must not drop what the other has to refuse.
  it('refuses unknown members when forRoot asks for it, also next to the plain import', async () => {
    const strict = JsonApiModule.forRoot({ validation: { refuseUnknownMembers: true } });

    const body = { data: { type: 'knobs', id: '0192f0c2-0000-7000-8000-000000000001', atributes: {} } };

    for (const imports of [[strict], [JsonApiModule, strict]]) {
      const moduleRef = await Test.createTestingModule({ imports }).compile();

      await moduleRef.init();

      const [pipe] = globalPipesOf(moduleRef);

      await expect(pipe.transform(body, { type: 'body', metatype: UpdateKnobDto })).rejects.toBeInstanceOf(
        HttpException
      );
    }
  });

  it('registers one global pipe either way, not one per import style', async () => {
    // `forRoot` overrides the options token rather than adding a second set of
    // enhancers; a duplicate APP_PIPE would mean two pipes on every request.
    for (const imports of [[JsonApiModule], [JsonApiModule.forRoot()]]) {
      const moduleRef = await Test.createTestingModule({ imports }).compile();

      await moduleRef.init();

      expect(globalPipesOf(moduleRef)).toHaveLength(1);
    }
  });
});
