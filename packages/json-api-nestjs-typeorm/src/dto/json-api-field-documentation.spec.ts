import 'reflect-metadata';
import { Controller } from '@nestjs/common';
import { ApiProperty, DECORATORS, DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { Column, ManyToOne, type Relation } from 'typeorm';
import { describe, expect, it } from 'vitest';

import type { ClassType } from '@elegantech/json-api-core';

import { JSON_API_EXTRA_MODELS_KEY } from '#/constants.js';

import { JsonApiResourceField } from '../decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { JsonApiFetchResource } from '../decorators/json-api-rest-decorators.js';
import {
  clearJsonApiDtoCache,
  getJsonApiCreateDto,
  getJsonApiResourceObjectDto,
  getJsonApiUpdateDto,
} from './json-api-dto-factory.js';
import { OPENAPI_METADATA_FACTORY } from './json-api-field-documentation.js';

@JsonApiResource({ resourceType: 'authors' })
class Author {
  @Column('uuid')
  id?: string;
}

@JsonApiResource({ resourceType: 'articles' })
class Article {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  @JsonApiResourceField({ description: 'Headline shown in listings.', example: 'Hello, world' })
  title?: string;

  @Column('varchar')
  @JsonApiResourceField({ examples: ['draft', 'published'] })
  status?: string;

  @Column('varchar')
  @JsonApiResourceField({ readOnly: true, deprecated: true })
  legacyCode?: string;

  @Column('varchar')
  summary?: string;

  @ManyToOne(() => Author, { nullable: true })
  @JsonApiResourceField({ description: 'Who wrote it.', deprecated: true })
  author?: Relation<Author> | null;
}

interface IDocumentedProperty {
  required?: boolean;
  type?: unknown;
  description?: string;
  example?: unknown;
  examples?: unknown[];
  deprecated?: boolean;
  readOnly?: boolean;
}

/**
 * The nested schemas of a document reach Swagger as the extra models registered alongside it — picked by the suffix
 * each generated name carries.
 */
const documentSchema = (dto: ClassType<unknown>, suffix: string): ClassType<unknown> => {
  const models = ((dto as unknown as Record<string, unknown>)[JSON_API_EXTRA_MODELS_KEY] ?? []) as ClassType<unknown>[];

  const found = models.find((model) => model.name.endsWith(suffix));

  if (!found) {
    throw new Error(`No ${suffix} among [${models.map((model) => model.name).join(', ')}].`);
  }

  return found;
};

const readModels = (entity: ClassType<object>): ClassType<unknown>[] => getJsonApiResourceObjectDto(entity).ExtraModels;

const readSchema = (entity: ClassType<object>, suffix: string): ClassType<unknown> => {
  const found = readModels(entity).find((model) => model.name === `${entity.name}${suffix}`);

  if (!found) {
    throw new Error(`No ${entity.name}${suffix} among the read models.`);
  }

  return found;
};

/**
 * What `@ApiProperty` recorded on the generated class — what Swagger reads first.
 */
const modelProperty = (dto: ClassType<unknown>, key: string): IDocumentedProperty | undefined =>
  Reflect.getMetadata(DECORATORS.API_MODEL_PROPERTIES, dto.prototype as object, key) as IDocumentedProperty | undefined;

/**
 * What the generated class's metadata factory hands Swagger for `key` — evaluated now, the way Swagger evaluates it.
 */
const factoryProperty = (dto: ClassType<unknown>, key: string): IDocumentedProperty | undefined => {
  const factory = (dto as unknown as Record<string, (() => Record<string, IDocumentedProperty>) | undefined>)[
    OPENAPI_METADATA_FACTORY
  ];

  return factory?.()[key];
};

/**
 * Stands in for the `@nestjs/swagger` CLI plugin: a static factory on the class, as the plugin generates under `tsc`
 * and as `SwaggerModule.loadPluginMetadata()` attaches under SWC — the latter only at bootstrap, after the documents
 * were built.
 */
const attachPluginMetadata = (target: ClassType<object>, metadata: Record<string, IDocumentedProperty>): void => {
  Object.defineProperty(target, OPENAPI_METADATA_FACTORY, { value: () => metadata, configurable: true });
};

describe('field documentation — declared with @JsonApiResourceField', () => {
  it.each([
    ['the served resource object', (): ClassType<unknown> => readSchema(Article, 'AttributesDto')],
    ['the create document', (): ClassType<unknown> => documentSchema(getJsonApiCreateDto(Article), 'AttributesDto')],
    ['the update document', (): ClassType<unknown> => documentSchema(getJsonApiUpdateDto(Article), 'AttributesDto')],
  ])('documents an attribute in %s', (_document, schema) => {
    expect(modelProperty(schema(), 'title')).toMatchObject({
      description: 'Headline shown in listings.',
      example: 'Hello, world',
    });

    expect(factoryProperty(schema(), 'title')).toMatchObject({
      description: 'Headline shown in listings.',
      example: 'Hello, world',
    });
  });

  it('publishes several examples as an array', () => {
    const property = modelProperty(readSchema(Article, 'AttributesDto'), 'status');

    expect(property?.examples).toEqual(['draft', 'published']);

    expect(property?.example).toBeUndefined();
  });

  it('documents a deprecation next to the access flags derived for it', () => {
    expect(modelProperty(readSchema(Article, 'AttributesDto'), 'legacyCode')).toMatchObject({
      deprecated: true,
      readOnly: true,
    });
  });

  it('leaves an attribute that declares nothing undocumented', () => {
    const property = modelProperty(readSchema(Article, 'AttributesDto'), 'summary');

    expect(property).toBeDefined();

    expect(property?.description).toBeUndefined();
  });

  it('documents a relationship, optional or required', () => {
    clearJsonApiDtoCache(Article);

    const optional = documentSchema(getJsonApiCreateDto(Article), 'RelationshipsDto');

    const required = documentSchema(
      getJsonApiCreateDto(Article, { requiredRelationships: ['author'] }),
      'RelationshipsDto'
    );

    for (const schema of [optional, required]) {
      expect(modelProperty(schema, 'author')).toMatchObject({ description: 'Who wrote it.', deprecated: true });
    }
  });

  it('refuses an example on a relationship, in every document of the entity', () => {
    @JsonApiResource({ resourceType: 'reviews' })
    class Review {
      @Column('uuid')
      id?: string;

      @ManyToOne(() => Author, { nullable: true })
      @JsonApiResourceField({ example: 'someone' })
      reviewer?: Relation<Author> | null;
    }

    const error = /Review\.reviewer declares an example, but reviewer is a relationship/;

    expect(() => getJsonApiResourceObjectDto(Review)).toThrow(error);

    // Even where the document leaves the relation out.
    expect(() => getJsonApiCreateDto(Review, { relationshipsExclude: ['reviewer'] })).toThrow(error);
  });
});

describe('field documentation — completed from the CLI plugin JSDoc', () => {
  @JsonApiResource({ resourceType: 'notes' })
  class Note {
    @Column('uuid')
    id?: string;

    @Column('varchar')
    body?: string;

    @Column('varchar')
    @JsonApiResourceField({ description: 'Declared.' })
    title?: string;

    @Column('varchar')
    @JsonApiResourceField({ example: 'declared' })
    tag?: string;

    @ManyToOne(() => Author, { nullable: true })
    owner?: Relation<Author> | null;
  }

  // Built before the plugin metadata exists, as under SWC.
  const AttributesDto = readSchema(Note, 'AttributesDto');

  const RelationshipsDto = readSchema(Note, 'RelationshipsDto');

  attachPluginMetadata(Note, {
    body: { required: true, type: () => Number, description: 'From JSDoc.', examples: ['a', 'b'], deprecated: true },
    title: { required: true, type: () => String, description: 'From JSDoc.' },
    tag: { required: true, type: () => String, examples: ['x', 'y'] },
    owner: { required: true, type: () => Author, description: 'Owner, from JSDoc.', example: 'nobody' },
  });

  it('reads the JSDoc when Swagger asks, not when the document is built', () => {
    expect(factoryProperty(AttributesDto, 'body')).toMatchObject({
      description: 'From JSDoc.',
      examples: ['a', 'b'],
      deprecated: true,
    });
  });

  it('takes only documentation from the plugin, never its type or requiredness', () => {
    const property = factoryProperty(AttributesDto, 'body');

    expect(property?.required).toBe(false);

    const type = property?.type;

    expect(type).toBeTypeOf('function');

    expect((type as () => unknown)()).toBe(String);
  });

  it('lets the declaration win over the JSDoc, member by member', () => {
    expect(factoryProperty(AttributesDto, 'title')?.description).toBe('Declared.');
  });

  it('counts `example` and `examples` as one member', () => {
    const property = factoryProperty(AttributesDto, 'tag');

    expect(property?.example).toBe('declared');

    expect(property?.examples).toBeUndefined();
  });

  it('keeps the JSDoc description of a relationship, never its example', () => {
    const property = factoryProperty(RelationshipsDto, 'owner');

    expect(property?.description).toBe('Owner, from JSDoc.');

    expect(property?.example).toBeUndefined();
  });

  it('finds an inherited property on the class the plugin described it on', () => {
    class AuditedBase {
      @Column('varchar')
      createdBy?: string;
    }

    @JsonApiResource({ resourceType: 'audited-notes' })
    class AuditedNote extends AuditedBase {
      @Column('uuid')
      id?: string;

      @Column('varchar')
      text?: string;
    }

    attachPluginMetadata(AuditedBase, { createdBy: { description: 'Who created it.' } });

    attachPluginMetadata(AuditedNote, { text: { description: 'The note itself.' } });

    const schema = readSchema(AuditedNote, 'AttributesDto');

    expect(factoryProperty(schema, 'createdBy')?.description).toBe('Who created it.');

    expect(factoryProperty(schema, 'text')?.description).toBe('The note itself.');
  });
});

// End to end through `SwaggerModule.createDocument`, the only place that proves the
// precedence: Swagger merges a class's metadata factory *under* its `@ApiProperty`.
describe('field documentation — in the generated OpenAPI document', () => {
  @JsonApiResource({ resourceType: 'memos' })
  class Memo {
    @Column('uuid')
    id?: string;

    @Column('varchar')
    @JsonApiResourceField({ description: 'Declared.', example: 'declared' })
    title?: string;

    @Column('varchar')
    body?: string;
  }

  // A plain resource class describes itself with `@ApiProperty`; the declaration
  // is merged into that schema, and wins over it.
  @JsonApiResource({ resourceType: 'reports' })
  class Report {
    id?: string;

    @ApiProperty({ description: 'Own description.', example: 'own' })
    @JsonApiResourceField({ description: 'Declared.', examples: ['a', 'b'] })
    title?: string;

    @ApiProperty({ description: 'Own description.' })
    total?: number;
  }

  @Controller()
  class DocumentedController {
    @JsonApiFetchResource(Memo)
    getMemo(): void {}

    @JsonApiFetchResource(Report)
    getReport(): void {}
  }

  const generateDocument = async (): Promise<OpenAPIObject> => {
    const moduleRef = await Test.createTestingModule({ controllers: [DocumentedController] }).compile();

    const app = moduleRef.createNestApplication();

    await app.init();

    try {
      return SwaggerModule.createDocument(app, new DocumentBuilder().build());
    } finally {
      await app.close();
    }
  };

  const generatedSchema = (
    document: OpenAPIObject,
    name: string
  ): { properties?: Record<string, IDocumentedProperty>; required?: string[] } => {
    const schema = document.components?.schemas?.[name];

    if (!schema) {
      throw new Error(`No ${name} schema in the generated document.`);
    }

    return schema as { properties?: Record<string, IDocumentedProperty>; required?: string[] };
  };

  const schemaProperties = (document: OpenAPIObject, name: string): Record<string, IDocumentedProperty> =>
    generatedSchema(document, name).properties ?? {};

  it('publishes the declaration over the JSDoc, and the JSDoc where nothing is declared', async () => {
    attachPluginMetadata(Memo, {
      title: { required: true, type: () => String, description: 'From JSDoc.', examples: ['x', 'y'] },
      body: { required: true, type: () => Number, description: 'From JSDoc.', deprecated: true },
    });

    const document = await generateDocument();

    const properties = schemaProperties(document, 'MemoAttributesDto');

    expect(properties.title).toMatchObject({ description: 'Declared.', example: 'declared' });

    expect(properties.title?.examples).toBeUndefined();

    expect(properties.body).toMatchObject({ type: 'string', description: 'From JSDoc.', deprecated: true });

    expect(generatedSchema(document, 'MemoAttributesDto').required ?? []).toEqual([]);
  });

  it('merges the declaration into a plain resource class schema', async () => {
    const properties = schemaProperties(await generateDocument(), 'Report');

    expect(properties.title).toMatchObject({ description: 'Declared.', examples: ['a', 'b'] });

    expect(properties.title?.example).toBeUndefined();

    expect(properties.total?.description).toBe('Own description.');
  });
});
