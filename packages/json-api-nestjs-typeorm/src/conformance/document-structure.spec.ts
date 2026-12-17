import '@elegantech/json-api-testing/vitest';
import type { Type } from '@nestjs/common';

import { Test } from '@nestjs/testing';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { IJsonApiResourceData } from '@elegantech/json-api-core';

import { JsonApiController } from '#/decorators/json-api-controller.decorator.js';
import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';
import { JsonApiFetchResource } from '#/decorators/json-api-rest-decorators.js';
import { JsonApiModule } from '#/json-api.module.js';

import { ConformanceApi } from '../test-support/conformance-api.js';
import { ANA } from '../test-support/conformance-resources.js';
import { adapterUnavailable, HTTP_ADAPTERS } from '../test-support/http-adapters.js';

const article = (members: Record<string, unknown> = {}, attributes: Record<string, unknown> = {}): object => ({
  data: { type: 'articles', attributes: { title: 'Chamber Music', ...attributes }, ...members },
});

const identify = ({ type, id }: { type: string; id: string }): string => `${type}:${id}`;

/**
 * The resources `resource` links to, through any of its relationships.
 */
const linkedFrom = ({ relationships = {} }: IJsonApiResourceData): string[] =>
  Object.values(relationships)
    .flatMap(({ data }) => (Array.isArray(data) ? data : data ? [data] : []))
    .map((identifier) => identify(identifier));

/**
 * Starts and stops an application that serves `resource`.
 */
const serve = async (resource: Type): Promise<void> => {
  @JsonApiController()
  class ResourceController {
    @JsonApiFetchResource(resource)
    findOne(): null {
      return null;
    }
  }

  const moduleReference = await Test.createTestingModule({
    imports: [JsonApiModule],
    controllers: [ResourceController],
  }).compile();

  const app = moduleReference.createNestApplication();

  await app.init();

  await app.close();
};

// Each block is named after the section of the specification it checks: https://jsonapi.org/format/1.1/#<section>.
// A rule the server does not meet yet is marked with `it.fails` and the issue that tracks it.
describe('JSON:API 1.1 conformance: document structure', () => {
  for (const adapter of HTTP_ADAPTERS) {
    describe.skipIf(adapterUnavailable(adapter))(`on ${adapter}`, () => {
      const api = new ConformanceApi(adapter);

      beforeAll(() => api.start());

      beforeEach(() => api.reset());

      afterAll(() => api.stop());

      describe('document-top-level, document-resource-objects', () => {
        it.each([
          ['a resource', '/articles/1'],
          ['a resource with related ones', '/articles/1?include=author.avatar,tags'],
          ['a collection', '/articles'],
          ['an empty collection', '/articles?filter[title]=none'],
          ['a relationship', '/articles/1/relationships/tags'],
          ['a resource that does not exist', '/articles/999'],
          ['an invalid parameter', '/articles?sort=nothing'],
        ])('answers %s with a valid document', async (_case, url) => {
          const { body } = await api.get(url);

          expect(body).toBeJsonApiDocument();
        });

        it('represents a collection as an array, even with one resource', async () => {
          const { body } = await api.get('/articles?filter[title]=Ulysses');

          expect(body.data).toEqual([expect.objectContaining({ type: 'articles', id: '1' })]);
        });
      });

      describe('document-structure', () => {
        it('accepts the members the specification defines and the server does not use', async () => {
          const { status } = await api.post('/articles', {
            ...article({ meta: { draft: true }, links: { self: '/articles/new' } }),
            meta: { source: 'import' },
          });

          expect(status).toBe(201);
        });

        it.fails('ignores a member of the document it does not know (#47)', async () => {
          const { status } = await api.post('/articles', { ...article(), foo: 'bar' });

          expect(status).toBe(201);
        });

        it.fails('ignores a member of the resource object it does not know (#47)', async () => {
          const { status } = await api.post('/articles', article({ foo: 'bar' }));

          expect(status).toBe(201);
        });
      });

      describe('document-jsonapi-object', () => {
        it('does not negotiate an extension through this member', async () => {
          const { status } = await api.post('/articles', {
            ...article(),
            jsonapi: { version: '1.1', ext: ['https://example.com/ext'] },
          });

          expect(status).toBe(201);
        });
      });

      describe('document-resource-object-identification', () => {
        it('serves an id as a string, whatever the column holds', async () => {
          const { body } = await api.get('/articles/1?include=tags');

          expect(body.data.id).toBe('1');

          expect(body.data.relationships.tags.data[0]).toEqual({ type: 'tags', id: '1' });
        });

        it.fails('accepts a lid in a resource to create (#47)', async () => {
          const { status } = await api.post('/articles', article({ lid: 'local-1' }));

          expect(status).toBe(201);
        });
      });

      describe('document-resource-object-attributes', () => {
        it('serves a foreign key as a relationship and not as an attribute', async () => {
          const { body } = await api.get('/articles/1');

          expect(body.data.attributes).not.toHaveProperty('editorId');

          expect(body.data.relationships).toHaveProperty('editor');
        });
      });

      describe('document-resource-object-linkage', () => {
        it('links an empty to-many relationship to an empty array', async () => {
          const { body } = await api.get('/articles/2?include=tags');

          expect(body.data.relationships.tags).toMatchObject({ data: [] });
        });

        it.fails('links an empty to-one relationship to null (#52)', async () => {
          const { body } = await api.get('/articles/2?include=author');

          expect(body.data.relationships).toMatchObject({ author: { data: null } });
        });
      });

      describe('document-compound-documents', () => {
        it('includes each resource once, and only when another one links to it', async () => {
          const { body } = await api.get('/articles?include=author.avatar,comments.author,tags');

          const data = body.data as IJsonApiResourceData[];

          const included = body.included as IJsonApiResourceData[];

          const served = [...data, ...included].map((resource) => identify(resource));

          expect(new Set(served).size).toBe(served.length);

          const linked = new Set([...data, ...included].flatMap((resource) => linkedFrom(resource)));

          expect(included.map((resource) => identify(resource)).filter((resource) => !linked.has(resource))).toEqual(
            []
          );
        });
      });

      describe('document-member-names-at-members', () => {
        it.fails('ignores an @-member of the attributes (#47)', async () => {
          const { status } = await api.post('/articles', article({}, { '@note': 'imported' }));

          expect(status).toBe(201);
        });

        it.fails('ignores an @-member of a relationship (#47)', async () => {
          const relationships = { author: { data: { type: 'people', id: ANA }, '@note': 'imported' } };

          const { status } = await api.post('/articles', article({ relationships }));

          expect(status).toBe(201);
        });
      });
    });
  }

  describe('names an application declares', () => {
    it('starts with legal ones', async () => {
      @Entity()
      @JsonApiResource({ resourceType: 'legal-names' })
      class Legal {
        @PrimaryGeneratedColumn()
        id?: number;

        @Column('varchar')
        kind?: string;
      }

      await expect(serve(Legal)).resolves.toBeUndefined();
    });

    it.fails('does not start with an attribute called type (#58, document-resource-object-fields)', async () => {
      @Entity()
      @JsonApiResource({ resourceType: 'typed-resources' })
      class Typed {
        @PrimaryGeneratedColumn()
        id?: number;

        @Column('varchar')
        type?: string;
      }

      await expect(serve(Typed)).rejects.toThrow(/Typed/u);
    });

    it.fails('does not start with a reserved character in the name of a field (#58, document-member-names)', async () => {
      @Entity()
      @JsonApiResource({ resourceType: 'reserved-names' })
      class Reserved {
        @PrimaryGeneratedColumn()
        id?: number;

        @Column('varchar')
        'first+last'?: string;
      }

      await expect(serve(Reserved)).rejects.toThrow(/Reserved/u);
    });

    it.fails('does not start with a reserved character in a resource type (#58, document-member-names)', async () => {
      @Entity()
      @JsonApiResource({ resourceType: 'reserved.type' })
      class ReservedType {
        @PrimaryGeneratedColumn()
        id?: number;
      }

      await expect(serve(ReservedType)).rejects.toThrow(/ReservedType/u);
    });
  });
});
