import type { IncomingMessage, ServerResponse } from 'node:http';

import { type CallHandler, type ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Expose, Transform } from 'class-transformer';
import { lastValueFrom, of } from 'rxjs';
import { Column, ManyToOne, RelationId } from 'typeorm';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  buildOpenEndedPageMeta,
  type IJsonApiMultipleResponse,
  type IJsonApiSingleResponse,
} from '@elegantech/json-api-core';

import { JSON_API_MEDIA_TYPE } from '../constants.js';
import { JsonApiResourceField } from '../decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { Produces } from '../decorators/produces.decorator.js';
import { JsonApiInterceptor } from './json-api.interceptor.js';

@JsonApiResource({ resourceType: 'authors' })
class InterceptorAuthor {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  name?: string;
}

// Intentionally NOT a JSON:API resource (no `@JsonApiResource`).
class InterceptorSecret {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  value?: string;
}

@JsonApiResource({ resourceType: 'posts' })
class InterceptorPost {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  title?: string;

  @Column('int')
  views?: number;

  @ManyToOne(() => InterceptorAuthor)
  author?: InterceptorAuthor;

  @ManyToOne(() => InterceptorSecret)
  secret?: InterceptorSecret;

  // A relation the resource declines to serve. The target IS a resource, so nothing
  // but the declaration keeps it out of the response.
  @ManyToOne(() => InterceptorAuthor)
  @JsonApiResourceField({ hidden: true })
  reviewer?: InterceptorAuthor;
}

@JsonApiResource({ resourceType: 'vaults', fieldsExclude: ['secretValue'] })
class InterceptorVault {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;

  @Column('varchar')
  secretValue?: string;
}

// The per-property form of the same statement. `secretValue` is hidden by the
// resource-level `fieldsExclude` above; `passwordHash` by its own declaration; and
// `internalScore` declares only query restrictions, so it is still serialized —
// the axes are independent in both directions.
@JsonApiResource({ resourceType: 'accounts' })
class InterceptorAccount {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  email?: string;

  @Column('varchar')
  @JsonApiResourceField({ hidden: true })
  passwordHash?: string;

  @Column('int')
  @JsonApiResourceField({ filterable: false, sortable: false })
  internalScore?: number;
}

// Self-referential to-one with a `<relation>Id` FK mirror — exercises linkage
// derived from the FK alone (relation not loaded) and primary de-duplication.
@JsonApiResource({ resourceType: 'people' })
class InterceptorPerson {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  name?: string;

  @ManyToOne(() => InterceptorPerson)
  manager?: InterceptorPerson;

  @RelationId('manager')
  @Column('uuid')
  managerId?: string;
}

// Reads the first locale off an opaque class-transformer `context`, without any
// localization library — proves the interceptor forwards `request.localization`.
const firstLocale = (options: unknown): string => {
  if (typeof options === 'object' && options !== null && 'context' in options) {
    const context = options.context;

    if (typeof context === 'object' && context !== null && 'locales' in context) {
      const locales = context.locales;

      if (Array.isArray(locales) && typeof locales[0] === 'string') {
        return locales[0];
      }
    }
  }

  return 'none';
};

// Mirrors how a localized-projection decorator reads a value from the request context.
@JsonApiResource({ resourceType: 'banners' })
class InterceptorBanner {
  @Column('uuid')
  id?: string;

  @Expose({ toPlainOnly: true })
  @Transform(({ options }) => firstLocale(options), { toPlainOnly: true })
  locale?: string;
}

// Minimal response stand-in capturing headers / status.
const createResponse = (): ServerResponse => {
  const headers = new Map<string, unknown>();

  const response = {
    statusCode: 200,
    setHeader(key: string, value: unknown): void {
      headers.set(key.toLowerCase(), value);
    },
    getHeader(key: string): unknown {
      return headers.get(key.toLowerCase());
    },
  };

  return response as unknown as ServerResponse;
};

const noop = (): void => undefined;

const createContext = (
  request: IncomingMessage,
  response: ServerResponse,
  handler: () => unknown = noop,
  controller: object = class {}
): ExecutionContext =>
  ({
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
    getHandler: () => handler,
    getClass: () => controller,
  }) as unknown as ExecutionContext;

describe('JsonApiInterceptor', () => {
  let interceptor: JsonApiInterceptor;

  beforeEach(() => {
    interceptor = new JsonApiInterceptor(new Reflector());
  });

  const run = (
    payload: unknown,
    url: string,
    query: Record<string, unknown>,
    localization?: unknown
  ): Promise<unknown> => {
    const request = {
      method: 'GET',
      headers: { accept: JSON_API_MEDIA_TYPE },
      url,
      query,
      localization,
    } as unknown as IncomingMessage;

    const handler: CallHandler = { handle: () => of(payload) };

    return lastValueFrom(interceptor.intercept(createContext(request, createResponse()), handler));
  };

  const author = Object.assign(new InterceptorAuthor(), { id: 'a1', name: 'Jane' });

  const post = Object.assign(new InterceptorPost(), { id: 'p1', title: 'Hello', views: 7, author });

  it('serves neither linkage nor included for an unreadable relation', async () => {
    const reviewer = Object.assign(new InterceptorAuthor(), { id: 'a2', name: 'Reviewer' });

    // Loaded onto the entity — as an eager relation or a service's own query would.
    const reviewed = Object.assign(new InterceptorPost(), { id: 'p2', title: 'Reviewed', author, reviewer });

    const result = (await run(reviewed, '/posts/p2', {})) as IJsonApiSingleResponse;

    expect(result.data.relationships).toHaveProperty('author');

    expect(result.data.relationships).not.toHaveProperty('reviewer');

    // The whole related resource object would otherwise ship in the compound document,
    // which is the leak the linkage check alone does not close.
    expect(result.included?.map((entry) => entry.id)).toEqual(['a1']);
  });

  it('wraps a single resource and populates included for loaded relations', async () => {
    const result = (await run(post, '/posts/p1', {})) as IJsonApiSingleResponse;

    expect(result.data).toEqual({
      type: 'posts',
      id: 'p1',
      attributes: { title: 'Hello', views: 7 },
      relationships: { author: { data: { type: 'authors', id: 'a1' } } },
    });

    expect(result.included).toEqual([{ type: 'authors', id: 'a1', attributes: { name: 'Jane' } }]);
  });

  it('applies sparse fieldsets per resource type', async () => {
    const result = (await run(post, '/posts/p1', { fields: { posts: 'title' } })) as IJsonApiSingleResponse;

    // The relationship is a field the fieldset does not name, and its resource is included all the same.
    expect(result.data).toEqual({ type: 'posts', id: 'p1', attributes: { title: 'Hello' } });

    // author is not constrained, so its attributes remain
    expect(result.included?.[0].attributes).toEqual({ name: 'Jane' });
  });

  it('serves the relationships a sparse fieldset names', async () => {
    const result = (await run(post, '/posts/p1', { fields: { posts: 'author' } })) as IJsonApiSingleResponse;

    expect(result.data).toEqual({
      type: 'posts',
      id: 'p1',
      relationships: { author: { data: { type: 'authors', id: 'a1' } } },
    });
  });

  it('serves every relationship under a sparse fieldset with `legacySparseFieldsets`', async () => {
    interceptor = new JsonApiInterceptor(new Reflector(), { legacySparseFieldsets: true });

    const result = (await run(post, '/posts/p1', { fields: { posts: 'title' } })) as IJsonApiSingleResponse;

    expect(result.data).toEqual({
      type: 'posts',
      id: 'p1',
      attributes: { title: 'Hello' },
      relationships: { author: { data: { type: 'authors', id: 'a1' } } },
    });
  });

  it('de-duplicates included resources across a collection', async () => {
    const second = Object.assign(new InterceptorPost(), { id: 'p2', title: 'World', views: 3, author });

    const payload = {
      data: [post, second],
      meta: { currentPage: 1, totalPages: 1 },
    };

    const result = (await run(payload, '/posts', {})) as IJsonApiMultipleResponse;

    expect(result.data.map((item) => item.id)).toEqual(['p1', 'p2']);

    // the shared author appears once
    expect(result.included).toEqual([{ type: 'authors', id: 'a1', attributes: { name: 'Jane' } }]);
  });

  it('never leaks a loaded relation into attributes (incl. non-resource targets)', async () => {
    const secret = Object.assign(new InterceptorSecret(), { id: 's1', value: 'sensitive' });

    const withSecret = Object.assign(new InterceptorPost(), { id: 'p3', title: 'Hi', views: 1, author, secret });

    const result = (await run(withSecret, '/posts/p3', {})) as IJsonApiSingleResponse;

    // `secret` (non-resource relation) is dropped from attributes and not included;
    // `author` (resource) surfaces as a relationship + included.
    expect(result.data.attributes).toEqual({ title: 'Hi', views: 1 });

    expect(result.data.relationships).toEqual({ author: { data: { type: 'authors', id: 'a1' } } });

    expect(result.included).toEqual([{ type: 'authors', id: 'a1', attributes: { name: 'Jane' } }]);
  });

  it('omits fieldsExclude columns from attributes', async () => {
    const vault = Object.assign(new InterceptorVault(), { id: 'v1', label: 'box', secretValue: 'top-secret' });

    const result = (await run(vault, '/vaults/v1', {})) as IJsonApiSingleResponse;

    expect(result.data.attributes).toEqual({ label: 'box' });
  });

  it('omits a `hidden` property from attributes, and keeps a query-restricted one', async () => {
    const account = Object.assign(new InterceptorAccount(), {
      id: 'a1',
      email: 'jane@example.test',
      passwordHash: 'argon2id$…',
      internalScore: 42,
    });

    const result = (await run(account, '/accounts/a1', {})) as IJsonApiSingleResponse;

    // `passwordHash` is gone (per-property `hidden`), `internalScore` survives
    // (`filterable`/`sortable` say nothing about the response) and `email` is
    // untouched.
    expect(result.data.attributes).toEqual({ email: 'jane@example.test', internalScore: 42 });
  });

  it('emits to-one linkage from the FK id when the relation is not loaded', async () => {
    const person = Object.assign(new InterceptorPerson(), { id: 'p3', name: 'Solo', managerId: 'p1' });

    const result = (await run(person, '/people/p3', {})) as IJsonApiSingleResponse;

    // `manager` is not loaded, but the `managerId` FK mirror still yields the linkage.
    expect(result.data.relationships).toEqual({ manager: { data: { type: 'people', id: 'p1' } } });

    // nothing is loaded to include; the FK mirror is hidden from attributes (its id
    // is exposed only as relationship linkage).
    expect(result.included).toBeUndefined();

    expect(result.data.attributes).toEqual({ name: 'Solo' });
  });

  it('does not duplicate a primary resource in included when a loaded relation links back to it', async () => {
    const boss = Object.assign(new InterceptorPerson(), { id: 'p1', name: 'Boss' });

    const report = Object.assign(new InterceptorPerson(), { id: 'p2', name: 'Report', manager: boss, managerId: 'p1' });

    const payload = {
      data: [boss, report],
      meta: { currentPage: 1, totalPages: 1 },
    };

    const result = (await run(payload, '/people', {})) as IJsonApiMultipleResponse;

    // `boss` is itself a primary resource, so the loaded `manager` is not re-included.
    expect(result.included).toBeUndefined();

    expect(result.data.find((item) => item.id === 'p2')?.relationships).toEqual({
      manager: { data: { type: 'people', id: 'p1' } },
    });

    // `boss` has neither a loaded manager nor a `managerId`, so it carries no relationships.
    expect(result.data.find((item) => item.id === 'p1')?.relationships).toBeUndefined();
  });

  it('includes what the paths of `include` name, and nothing else that is loaded', async () => {
    const named = (await run(post, '/posts/p1', { include: 'author' })) as IJsonApiSingleResponse;

    expect(named.included?.map((entry) => entry.id)).toEqual(['a1']);

    const empty = (await run(post, '/posts/p1', { include: '' })) as IJsonApiSingleResponse;

    // The author is loaded all the same, so the post still links to it.
    expect(empty.included).toEqual([]);

    expect(empty.data.relationships).toEqual({ author: { data: { type: 'authors', id: 'a1' } } });
  });

  it('completes a resource that two paths of `include` reach', async () => {
    const top = Object.assign(new InterceptorPerson(), { id: 'p0', name: 'Top' });

    // Two entities for one person: only the second was loaded with its own manager.
    const bare = Object.assign(new InterceptorPerson(), { id: 'p1', name: 'Boss' });

    const whole = Object.assign(new InterceptorPerson(), { id: 'p1', name: 'Boss', manager: top, managerId: 'p0' });

    const payload = {
      data: [
        Object.assign(new InterceptorPerson(), { id: 'p2', name: 'First', manager: bare, managerId: 'p1' }),
        Object.assign(new InterceptorPerson(), { id: 'p3', name: 'Second', manager: whole, managerId: 'p1' }),
      ],
      meta: { currentPage: 1, totalPages: 1 },
    };

    const result = (await run(payload, '/people', { include: 'manager.manager' })) as IJsonApiMultipleResponse;

    expect(result.included).toEqual([
      {
        type: 'people',
        id: 'p1',
        attributes: { name: 'Boss' },
        relationships: { manager: { data: { type: 'people', id: 'p0' } } },
      },
      { type: 'people', id: 'p0', attributes: { name: 'Top' } },
    ]);
  });

  it('links a to-one relationship that is loaded and empty to null', async () => {
    const orphan = Object.assign(new InterceptorPost(), { id: 'p3', title: 'Orphan', views: 0, author: null });

    const result = (await run(orphan, '/posts/p3', { include: 'author' })) as IJsonApiSingleResponse;

    expect(result.data.relationships).toEqual({ author: { data: null } });

    expect(result.included).toEqual([]);
  });

  // Express's `request.url` already carries the query string: appending `?page[number]=N` to it produced a second `?`
  // and lost every other parameter on the way back.
  it('builds pagination links on the request URL, keeping its other query params', async () => {
    const payload = { data: [post], meta: { currentPage: 2, totalPages: 3 } };

    const url = '/posts?filter[title]=Hello&page[number]=2&page[size]=1';

    const result = (await run(payload, url, {})) as IJsonApiMultipleResponse;

    expect(result.links).toEqual({
      self: url,
      first: '/posts?filter[title]=Hello&page[size]=1&page[number]=1',
      last: '/posts?filter[title]=Hello&page[size]=1&page[number]=3',
      prev: '/posts?filter[title]=Hello&page[size]=1&page[number]=1',
      next: '/posts?filter[title]=Hello&page[size]=1&page[number]=3',
    });
  });

  it('replaces a percent-encoded page number and builds links on a bare path', async () => {
    const payload = { data: [post], meta: { currentPage: 1, totalPages: 2 } };

    const encoded = (await run(payload, '/posts?page%5Bnumber%5D=1&sort=-views', {})) as IJsonApiMultipleResponse;

    expect(encoded.links?.next).toBe('/posts?sort=-views&page[number]=2');

    const bare = (await run(payload, '/posts', {})) as IJsonApiMultipleResponse;

    expect(bare.links?.next).toBe('/posts?page[number]=2');
  });

  it('links an open-ended page without `last`, and `next` only while one exists', async () => {
    const url = '/posts?page[number]=2';

    const middle = (await run(
      { data: [post], meta: buildOpenEndedPageMeta(1, 1, 2, true) },
      url,
      {}
    )) as IJsonApiMultipleResponse;

    expect(middle.links).toEqual({
      self: url,
      first: '/posts?page[number]=1',
      prev: '/posts?page[number]=1',
      next: '/posts?page[number]=3',
    });

    expect(middle.meta).toEqual({ itemCount: 1, itemsPerPage: 1, currentPage: 2, hasNextPage: true });

    const end = (await run(
      { data: [post], meta: buildOpenEndedPageMeta(1, 1, 2, false) },
      url,
      {}
    )) as IJsonApiMultipleResponse;

    expect(end.links?.next).toBeNull();

    expect(end.links).not.toHaveProperty('last');
  });

  it('forwards request localization to class-transformer as the serialization context', async () => {
    const banner = Object.assign(new InterceptorBanner(), { id: 'b1' });

    const localized = (await run(banner, '/banners/b1', {}, { locales: ['fr'] })) as IJsonApiSingleResponse;

    expect(localized.data.attributes).toEqual({ locale: 'fr' });

    const anonymous = (await run(banner, '/banners/b1', {})) as IJsonApiSingleResponse;

    expect(anonymous.data.attributes).toEqual({ locale: 'none' });
  });

  // What Express 5's default `simple` parser makes of `?page[number]=2`.
  const runWithFlatPageNumber = () => run(post, '/posts?page[number]=2', { 'page[number]': '2' });

  it('fails as a server error when the query parser left a bracketed parameter flat', () => {
    expect(runWithFlatPageNumber).toThrow(/'page\[number\]'.*query parser/u);

    // Not an HttpException: the global filter answers it as a 500 without the message, and logs the message.
    expect(runWithFlatPageNumber).not.toThrow(HttpException);
  });

  /**
   * What a handler that returns `payload` is answered with, and the status the response is left with.
   */
  const answer = async (
    method: string,
    payload: unknown,
    { prefer, query = {} }: { prefer?: string; query?: Record<string, unknown> } = {}
  ): Promise<{ result: unknown; status: number }> => {
    const request = {
      method,
      headers: { accept: JSON_API_MEDIA_TYPE, ...(prefer !== undefined && { prefer }) },
      url: '/posts/p1/author',
      query,
    } as unknown as IncomingMessage;

    const response = createResponse();

    const result = await lastValueFrom(
      interceptor.intercept(createContext(request, response), { handle: () => of(payload) })
    );

    return { result, status: response.statusCode };
  };

  describe('a handler that returns no resource', () => {
    it('answers a fetch with a document whose primary data is null', async () => {
      await expect(answer('GET', null)).resolves.toEqual({
        result: { jsonapi: { version: '1.1' }, data: null, links: { self: '/posts/p1/author' } },
        status: 200,
      });
    });

    it('answers it with an empty `included` when the fetch asks for one', async () => {
      const { result } = await answer('GET', null, { query: { include: 'avatar' } });

      expect(result).toMatchObject({ data: null, included: [] });
    });

    it('answers a fetch with the resource whatever the client prefers', async () => {
      const { result, status } = await answer('GET', post, { prefer: 'return=minimal' });

      expect(status).toBe(200);

      expect(result).toMatchObject({ data: { type: 'posts', id: 'p1' } });
    });

    it('still answers a write with no content, for no resource or by preference', async () => {
      await expect(answer('POST', null)).resolves.toEqual({ result: null, status: 204 });

      await expect(answer('PATCH', post, { prefer: 'return=minimal' })).resolves.toEqual({ result: null, status: 204 });
    });
  });

  describe('@Produces()', () => {
    class DocumentController {
      @Produces('application/json')
      openApi(): object {
        return {};
      }

      @Produces(JSON_API_MEDIA_TYPE)
      resource(): object {
        return {};
      }

      plain(): object {
        return {};
      }
    }

    const openApiDocument = { openapi: '3.1.0', info: { title: 'Docs', version: '1' }, paths: {} };

    const runOn = (handler: () => object, payload: unknown): { result: Promise<unknown>; response: ServerResponse } => {
      const request = {
        method: 'GET',
        headers: { accept: JSON_API_MEDIA_TYPE },
        url: '/docs',
        query: {},
      } as unknown as IncomingMessage;

      const response = createResponse();

      const context = createContext(request, response, handler, DocumentController);

      return { result: lastValueFrom(interceptor.intercept(context, { handle: () => of(payload) })), response };
    };

    it('passes through a route that produces another media type, even when the client asks for JSON:API', async () => {
      const { result, response } = runOn(DocumentController.prototype.openApi, openApiDocument);

      await expect(result).resolves.toBe(openApiDocument);

      expect(response.getHeader('content-type')).toBeUndefined();
    });

    it('cannot format that payload without it', async () => {
      // What the opt-out exists for: a document that is no resource ends in a 500 once the interceptor takes it.
      await expect(runOn(DocumentController.prototype.plain, openApiDocument).result).rejects.toMatchObject({
        status: 500,
      });
    });

    it('still formats a route that declares JSON:API itself', async () => {
      const { result } = runOn(DocumentController.prototype.resource, post);

      expect(await result).toMatchObject({ data: { type: 'posts', id: 'p1' } });
    });
  });
});
