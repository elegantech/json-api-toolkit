import { type ArgumentMetadata, UnprocessableEntityException } from '@nestjs/common';
import { IsOptional, IsUUID } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { JsonApiQueryParamsDto, JsonApiSingleQueryParamsDto } from '#/dto/json-api-query-params.dto.js';
import { JsonApiQueryParamsPipe } from '#/pipes/json-api-query-params.pipe.js';

class TenantQueryParamsDto extends JsonApiQueryParamsDto {
  @IsOptional()
  @IsUUID()
  tenant?: string;
}

const TENANT = '0b6f8a52-3f3e-4c2a-9d4e-6a2f1c8b7e10';

const query = (metatype: ArgumentMetadata['metatype']): ArgumentMetadata => ({ type: 'query', metatype });

describe('JsonApiQueryParamsPipe', () => {
  const pipe = new JsonApiQueryParamsPipe(JsonApiQueryParamsDto);

  // `Object` is what TypeScript records for a class imported with `import type`; nothing, for a build without metadata.
  describe.each([
    ['Object', Object],
    ['no class', undefined],
  ])('when the metadata holds %s', (_name, metatype) => {
    it('validates and transforms against the DTO of the decorator', async () => {
      const result = await pipe.transform({ fields: { articles: 'title,body' }, page: { size: '2' } }, query(metatype));

      expect(result).toBeInstanceOf(JsonApiQueryParamsDto);

      expect(result).toMatchObject({ fields: { articles: ['title', 'body'] }, page: { size: 2 } });
    });

    it('refuses a page that is not valid', async () => {
      await expect(pipe.transform({ page: { size: 'abc' } }, query(metatype))).rejects.toBeInstanceOf(
        UnprocessableEntityException
      );
    });

    it('refuses a parameter the DTO does not declare', async () => {
      await expect(pipe.transform({ tenant: TENANT }, query(metatype))).rejects.toBeInstanceOf(
        UnprocessableEntityException
      );
    });
  });

  it('uses a class the parameter declares, with its own validators', async () => {
    const result = await pipe.transform({ tenant: TENANT }, query(TenantQueryParamsDto));

    expect(result).toBeInstanceOf(TenantQueryParamsDto);

    expect(result).toMatchObject({ tenant: TENANT });
  });

  it('validates a single resource against the DTO it is given', async () => {
    const single = new JsonApiQueryParamsPipe(JsonApiSingleQueryParamsDto);

    await expect(single.transform({ page: { size: '2' } }, query(Object))).rejects.toBeInstanceOf(
      UnprocessableEntityException
    );
  });
});
