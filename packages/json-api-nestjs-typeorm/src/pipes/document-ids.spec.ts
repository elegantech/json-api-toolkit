import 'reflect-metadata';
import { Controller, HttpException } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { Column, ManyToMany, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { JsonApiFetchResource } from '../decorators/json-api-rest-decorators.js';
import { getJsonApiCreateDto, getJsonApiUpdateDto } from '../dto/json-api-dto-factory.js';
import { JsonApiValidationPipe } from './json-api-validation.pipe.js';

const UUID = '0192f0c2-0000-7000-8000-000000000001';

@JsonApiResource({ resourceType: 'publishers' })
class Publisher {
  @PrimaryGeneratedColumn('uuid')
  id?: string;
}

// The key every `@PrimaryGeneratedColumn()` gives an entity: an integer, with no column type declared.
@JsonApiResource({ resourceType: 'writers' })
class Writer {
  @PrimaryGeneratedColumn()
  id?: number;
}

// A natural key under a name of its own.
@JsonApiResource({ resourceType: 'languages', idPropertyName: 'code' })
class Language {
  @PrimaryColumn('varchar')
  code?: string;
}

@JsonApiResource({ resourceType: 'novels' })
class Novel {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column('varchar')
  title?: string;

  @ManyToOne(() => Writer)
  writer?: Writer;

  @ManyToOne(() => Publisher)
  publisher?: Publisher;

  @ManyToMany(() => Language)
  languages?: Language[];

  @ManyToMany(() => Writer)
  translators?: Writer[];
}

class CreateNovelDto extends getJsonApiCreateDto(Novel) {}

class UpdateNovelDto extends getJsonApiUpdateDto(Novel) {}

class UpdatePublisherDto extends getJsonApiUpdateDto(Publisher) {}

class UpdateLanguageDto extends getJsonApiUpdateDto(Language) {}

interface IReportedError {
  code?: string;
  source?: { pointer?: string };
}

/**
 * Code and pointer of every error a body raises against `metatype`; empty when it validates.
 */
const errorsOf = async (
  metatype: new () => object,
  body: unknown
): Promise<[code: string | undefined, pointer: string | undefined][]> => {
  try {
    await new JsonApiValidationPipe().transform(body, { type: 'body', metatype });

    return [];
  } catch (error) {
    if (!(error instanceof HttpException)) {
      throw error;
    }

    const { errors } = error.getResponse() as { errors: IReportedError[] };

    return errors.map(({ code, source }) => [code, source?.pointer]);
  }
};

const update = (type: string, id: unknown): unknown => ({ data: { type, id } });

const novel = (relationships: Record<string, unknown>): unknown => ({
  data: { type: 'novels', attributes: { title: 'Ulysses' }, relationships },
});

describe('the id of an update document', () => {
  it('is an integer, written as a string, for a resource keyed by one', async () => {
    await expect(errorsOf(UpdateNovelDto, update('novels', '1'))).resolves.toEqual([]);

    await expect(errorsOf(UpdateNovelDto, update('novels', 'one'))).resolves.toEqual([['matches', '/data/id']]);

    await expect(errorsOf(UpdateNovelDto, update('novels', '1.5'))).resolves.toEqual([['matches', '/data/id']]);

    // A document spells every id as a string, whatever the column holds.
    await expect(errorsOf(UpdateNovelDto, update('novels', 1))).resolves.toContainEqual(['isString', '/data/id']);
  });

  it('is a UUID for a resource keyed by one', async () => {
    await expect(errorsOf(UpdatePublisherDto, update('publishers', UUID))).resolves.toEqual([]);

    await expect(errorsOf(UpdatePublisherDto, update('publishers', '1'))).resolves.toEqual([['isUuid', '/data/id']]);
  });

  it('is any non-empty string for a resource keyed by text', async () => {
    await expect(errorsOf(UpdateLanguageDto, update('languages', 'es-419'))).resolves.toEqual([]);

    await expect(errorsOf(UpdateLanguageDto, update('languages', ''))).resolves.toEqual([['isNotEmpty', '/data/id']]);
  });
});

describe('the id of a resource a relationship names', () => {
  it('follows the key of that resource, not the one of the document', async () => {
    const accepted = novel({
      writer: { data: { type: 'writers', id: '7' } },
      publisher: { data: { type: 'publishers', id: UUID } },
      languages: { data: [{ type: 'languages', id: 'es-419' }] },
      translators: { data: [{ type: 'writers', id: '8' }] },
    });

    await expect(errorsOf(CreateNovelDto, accepted)).resolves.toEqual([]);
  });

  it('is refused where it is when it cannot be one', async () => {
    const refused = novel({
      writer: { data: { type: 'writers', id: UUID } },
      publisher: { data: { type: 'publishers', id: '7' } },
      translators: {
        data: [
          { type: 'writers', id: '8' },
          { type: 'writers', id: 'nine' },
        ],
      },
    });

    const errors = await errorsOf(CreateNovelDto, refused);

    expect(new Set(errors.map((error) => error.join(' ')))).toEqual(
      new Set([
        'matches /data/relationships/writer/data/id',
        'isUuid /data/relationships/publisher/data/id',
        'matches /data/relationships/translators/data/1/id',
      ])
    );
  });
});

describe('the id in the OpenAPI document', () => {
  @Controller()
  class NovelsController {
    @JsonApiFetchResource(Novel)
    getNovel(): void {}
  }

  it('is documented in the format that is validated', async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [NovelsController] }).compile();

    const app = moduleRef.createNestApplication();

    await app.init();

    const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());

    await app.close();

    const schemas = (document.components?.schemas ?? {}) as Record<string, { properties?: Record<string, unknown> }>;

    const idOf = (schema: string): unknown => schemas[schema]?.properties?.id;

    expect(idOf('NovelDataDto')).toEqual({ type: 'string', pattern: String.raw`^-?\d+$` });

    expect(idOf('PublisherIdentifierDto')).toEqual({ type: 'string', format: 'uuid' });

    expect(idOf('LanguageIdentifierDto')).toEqual({ type: 'string' });
  });
});
