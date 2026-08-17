import 'reflect-metadata';
import { Column } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResource } from './json-api-resource.decorator.js';
import {
  JsonApiCreateResource,
  JsonApiFetchResource,
  JsonApiFetchResourceCollection,
  resolveParamName,
} from './json-api-rest-decorators.js';

@JsonApiResource({ resourceType: 'widgets' })
class Widget {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  name?: string;
}

@JsonApiResource({ resourceType: 'widget-gadgets' })
class Gadget {
  @Column('uuid')
  id?: string;
}

class WidgetController {
  @JsonApiFetchResource(Widget)
  getOne(): void {}

  @JsonApiFetchResourceCollection(Widget)
  getMany(): void {}

  @JsonApiFetchResourceCollection(Widget, [Gadget, { pathSegment: 'gadgets' }])
  getNestedMany(): void {}

  @JsonApiFetchResourceCollection(Widget, Gadget)
  getNestedManyDefault(): void {}

  @JsonApiCreateResource(Widget, [Gadget, { pathSegment: 'gadgets' }])
  createNested(): void {}
}

// `@ApiQuery` stores its params on the handler function under this metadata key.
const queryParamNames = (method: string): string[] => {
  const handler = Object.getOwnPropertyDescriptor(WidgetController.prototype, method)?.value as object | undefined;

  const params =
    (Reflect.getMetadata('swagger/apiParameters', handler ?? {}) as Array<{ name: string; in: string }> | undefined) ??
    [];

  return params.filter((param) => param.in === 'query').map((param) => param.name);
};

describe('JSON:API route decorators — query-param OpenAPI docs', () => {
  it('documents include + fields on a resource fetch (no page/sort/filter)', () => {
    const names = queryParamNames('getOne');

    expect(names).toContain('include');

    expect(names).toContain('fields[widgets]');

    expect(names).not.toContain('sort');

    expect(names).not.toContain('filter');

    expect(names).not.toContain('page[number]');
  });

  it('documents page/sort/filter + include/fields on a collection fetch', () => {
    const names = queryParamNames('getMany');

    expect(names).toEqual(
      expect.arrayContaining(['include', 'fields[widgets]', 'sort', 'filter', 'page[number]', 'page[size]'])
    );
  });
});

// `@ApiTags` stores the route's tags on the handler under this metadata key.
const tagsOf = (method: string): string[] => {
  const handler = Object.getOwnPropertyDescriptor(WidgetController.prototype, method)?.value as object | undefined;

  return (Reflect.getMetadata('swagger/apiUseTags', handler ?? {}) as string[] | undefined) ?? [];
};

describe('JSON:API route decorators — derived OpenAPI tags', () => {
  it('tags a single resource / flat collection route with its humanized resource type', () => {
    expect(tagsOf('getOne')).toContain('Widgets');

    expect(tagsOf('getMany')).toContain('Widgets');
  });

  it('breadcrumbs a nested route, honouring the child pathSegment override', () => {
    expect(tagsOf('getNestedMany')).toContain('Widgets » Gadgets');

    expect(tagsOf('createNested')).toContain('Widgets » Gadgets');
  });

  it('breadcrumbs with the child resource type when no pathSegment is given', () => {
    expect(tagsOf('getNestedManyDefault')).toContain('Widgets » Widget Gadgets');
  });
});

// A non-entity (RPC-style) resource: plain class, no TypeORM decorators. Its
// `id` is deliberately undecorated; real resources describe their other
// properties with `@ApiProperty`.
@JsonApiResource({ resourceType: 'reports' })
class ReportResource {
  id?: string;

  title?: string;
}

class ReportController {
  @JsonApiCreateResource(ReportResource)
  create(): void {}

  @JsonApiFetchResource(ReportResource)
  getOne(): void {}

  @JsonApiFetchResourceCollection(ReportResource)
  getMany(): void {}
}

interface IRpcResourceObjectSchema {
  properties?: {
    type?: { enum?: string[] };
    id?: { type?: string };
    attributes?: { $ref?: string };
  };
}

interface IRpcEnvelopeSchema {
  properties?: {
    data?: IRpcResourceObjectSchema & { type?: string; items?: IRpcResourceObjectSchema };
  };
}

// `@ApiResponse` stores the route's responses on the handler keyed by status code.
const responsesOf = (method: string): Record<string, { content?: Record<string, { schema?: IRpcEnvelopeSchema }> }> => {
  const handler = Object.getOwnPropertyDescriptor(ReportController.prototype, method)?.value as object | undefined;

  return (
    (Reflect.getMetadata('swagger/apiResponse', handler ?? {}) as
      | Record<string, { content?: Record<string, { schema?: IRpcEnvelopeSchema }> }>
      | undefined) ?? {}
  );
};

describe('JSON:API route decorators — RPC (non-entity) resource responses', () => {
  it('documents the created envelope from the resource own schema', () => {
    const created = responsesOf('create')['201'];

    expect(created).toBeDefined();

    const schema = created?.content?.['application/vnd.api+json']?.schema;

    expect(schema?.properties?.data?.properties?.type?.enum).toEqual(['reports']);

    expect(schema?.properties?.data?.properties?.id?.type).toBe('string');

    expect(schema?.properties?.data?.properties?.attributes?.$ref).toContain('ReportResource');
  });

  it('documents the ok envelope on fetch routes', () => {
    const ok = responsesOf('getOne')['200'];

    expect(ok?.content?.['application/vnd.api+json']?.schema?.properties?.data).toBeDefined();
  });

  it('documents the collection envelope as an array of the same resource object', () => {
    const ok = responsesOf('getMany')['200'];

    expect(ok).toBeDefined();

    const data = ok?.content?.['application/vnd.api+json']?.schema?.properties?.data;

    expect(data?.type).toBe('array');

    expect(data?.items?.properties?.type?.enum).toEqual(['reports']);

    expect(data?.items?.properties?.id?.type).toBe('string');

    expect(data?.items?.properties?.attributes?.$ref).toContain('ReportResource');
  });
});

describe('resolveParamName — route param derivation', () => {
  it('singularizes properly, not by stripping a trailing s', () => {
    expect(resolveParamName(undefined, 'users')).toBe('user');

    expect(resolveParamName(undefined, 'coaches')).toBe('coach');

    expect(resolveParamName(undefined, 'customer-coaches')).toBe('customerCoach');

    expect(resolveParamName(undefined, 'identities')).toBe('identity');

    expect(resolveParamName(undefined, 'health-checks')).toBe('healthCheck');
  });

  it('honours an explicit paramName, including the null alias form', () => {
    expect(resolveParamName({ paramName: 'custom' }, 'coaches')).toBe('custom');

    expect(resolveParamName({ paramName: null }, 'coaches')).toBeNull();
  });
});
