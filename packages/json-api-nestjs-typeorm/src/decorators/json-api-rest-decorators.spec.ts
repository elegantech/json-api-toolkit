import 'reflect-metadata';
import { Column, ManyToOne } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResourceField } from './json-api-resource-field.decorator.js';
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

  // The parent's path segment carries its own param, which the route keeps as is.
  @JsonApiFetchResourceCollection([Widget, { pathSegment: 'widgets/:slug' }], Gadget)
  getNestedBySlug(): void {}

  // A parent addressed with no param of its own.
  @JsonApiCreateResource([Widget, { paramName: null }], Gadget)
  createNestedWithoutParam(): void {}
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

// One property per axis, to check that each query enum reflects its own — and only
// its own. The three are independent: `hidden` is about the response, `filterable` /
// `sortable` about the query surface.
@JsonApiResource({ resourceType: 'vaults' })
class Vault {
  @Column('uuid')
  id?: string;
}

@JsonApiResource({ resourceType: 'accounts' })
class Account {
  @Column('uuid')
  id?: string;

  @ManyToOne(() => Vault)
  vault?: Vault;

  // Not served, so never offered as something to include.
  @ManyToOne(() => Vault)
  @JsonApiResourceField({ hidden: true })
  shadowVault?: Vault;

  @Column('varchar')
  email?: string;

  // The motivating case: a jsonb locale map whose resolved text is what ships, while
  // searching inside it is exactly what the column is for.
  @Column('jsonb')
  @JsonApiResourceField({ hidden: true })
  translations?: Record<string, string>;

  @Column('int')
  @JsonApiResourceField({ filterable: false })
  internalScore?: number;

  @Column('varchar')
  @JsonApiResourceField({ sortable: false })
  biography?: string;
}

class AccountController {
  @JsonApiFetchResourceCollection(Account)
  getMany(): void {}
}

// Its only relationship returns to its own type.
@JsonApiResource({ resourceType: 'branches' })
class Branch {
  @Column('uuid')
  id?: string;

  @ManyToOne(() => Branch)
  parent?: Branch;
}

class BranchController {
  @JsonApiFetchResourceCollection(Branch)
  getMany(): void {}
}

// `@ApiQuery({ isArray: true, enum })` is stored as an array schema whose items
// carry the enum.
interface IDocumentedQueryParam {
  name: string;
  in: string;
  description?: string;
  schema?: { items?: { enum?: string[] } };
}

const collectionQueryParam = (controller: { prototype: object }, name: string): IDocumentedQueryParam | undefined => {
  const handler = Object.getOwnPropertyDescriptor(controller.prototype, 'getMany')?.value as object | undefined;

  const params = (Reflect.getMetadata('swagger/apiParameters', handler ?? {}) as IDocumentedQueryParam[]) ?? [];

  return params.find((param) => param.in === 'query' && param.name === name);
};

const accountQueryParam = (name: string): IDocumentedQueryParam | undefined =>
  collectionQueryParam(AccountController, name);

const accountQueryEnum = (name: string): string[] | undefined => accountQueryParam(name)?.schema?.items?.enum;

const branchQueryEnum = (name: string): string[] | undefined =>
  collectionQueryParam(BranchController, name)?.schema?.items?.enum;

describe('JSON:API route decorators — one access axis per query enum', () => {
  it('offers only `readable` attributes as sparse fields', () => {
    const fields = accountQueryEnum('fields[accounts]');

    expect(fields).toEqual(expect.arrayContaining(['email', 'internalScore', 'biography']));

    // `hidden`: never serialized, so never worth selecting.
    expect(fields).not.toContain('translations');

    // Structural, unrelated to access: `id` is always returned.
    expect(fields).not.toContain('id');
  });

  it('offers the readable relationships as sparse fields too', () => {
    const fields = accountQueryEnum('fields[accounts]');

    expect(fields).toContain('vault');

    expect(fields).not.toContain('shadowVault');
  });

  it('offers only `sortable` columns as sort fields, hidden ones included', () => {
    const sort = accountQueryEnum('sort');

    expect(sort).toEqual(expect.arrayContaining(['email', '-email', 'internalScore', 'translations', '-translations']));

    expect(sort).not.toContain('biography');

    expect(sort).not.toContain('-biography');
  });

  it('offers only readable relations as include paths', () => {
    const includes = accountQueryEnum('include');

    expect(includes).toContain('vault');

    // The enum must match what the query layer accepts, or the document advertises a 400.
    expect(includes).not.toContain('shadowVault');
  });

  it('offers the include paths that return to a resource type', () => {
    const includes = branchQueryEnum('include');

    expect(includes).toEqual(['parent', 'parent.parent']);
  });

  it('documents only `filterable` columns as filter targets, hidden ones included', () => {
    const description = accountQueryParam('filter')?.description ?? '';

    expect(description).toContain('translations');

    expect(description).toContain('biography');

    expect(description).not.toContain('internalScore');
  });

  it('documents the names of the URL, with no "$"', () => {
    const description = accountQueryParam('filter')?.description ?? '';

    expect(description).toContain('filter[age][gte]=18');

    expect(description).not.toContain('$');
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

  // Otherwise a create that only exists under its parent is missing from the
  // resource's own tag, where anyone looking for it would look first.
  it('also tags a nested route with the child resource on its own', () => {
    expect(tagsOf('getNestedMany')).toContain('Widget Gadgets');

    expect(tagsOf('createNested')).toContain('Widget Gadgets');
  });

  it('tags a nested route with exactly the breadcrumb and the child resource, in that order', () => {
    expect(tagsOf('getNestedManyDefault')).toEqual(['Widgets » Widget Gadgets', 'Widget Gadgets']);
  });
});

// `@ApiOperation` stores the operation on the handler under this metadata key.
const descriptionOf = (method: string): string => {
  const handler = Object.getOwnPropertyDescriptor(WidgetController.prototype, method)?.value as object | undefined;

  const operation = Reflect.getMetadata('swagger/apiOperation', handler ?? {}) as { description?: string } | undefined;

  return operation?.description ?? '';
};

describe('JSON:API route decorators — derived OpenAPI descriptions', () => {
  it('leaves a top-level route with the plain operation description', () => {
    expect(descriptionOf('getMany')).toContain('Fetches a collection of `widgets` resources');

    expect(descriptionOf('getMany')).not.toContain('Nested route');
  });

  it('tells a nested collection which parent scopes it', () => {
    const description = descriptionOf('getNestedMany');

    expect(description).toContain('Fetches a collection of `widget-gadgets` resources');

    expect(description).toContain('Scoped to the parent `widgets` resource named by `:widget` in the path');

    expect(description).toContain('only the `widget-gadgets` related to it are returned');
  });

  it('tells a nested create that the parent comes from the URL, not the document', () => {
    const description = descriptionOf('createNested');

    expect(description).toContain('Creates a `widget-gadgets` resource from a JSON:API document');

    expect(description).toContain('the parent `widgets` resource named by `:widget` in the path');

    expect(description).toContain("the parent comes from the URL instead of the document's `relationships`");
  });

  it('names the param the parent path segment embeds, the one the route actually has', () => {
    expect(descriptionOf('getNestedBySlug')).toContain('`widgets` resource named by `:slug` in the path');
  });

  it('names no param for a parent addressed without one', () => {
    expect(descriptionOf('createNestedWithoutParam')).toContain('the parent `widgets` resource of the path');
  });

  // The docs UI renders GitHub-flavoured alerts; a plain paragraph would read
  // as more of the generic verb description.
  it('renders the nested note as a docs-UI alert block', () => {
    expect(descriptionOf('createNested')).toContain('> [!note]\n> **Nested route.**');

    expect(descriptionOf('getNestedMany')).toContain('> [!note]\n> **Nested route.**');

    expect(descriptionOf('getMany')).not.toContain('[!note]');
  });

  // Whether a flat sibling route is registered is unknown to the decorator, so
  // claiming one would be wrong wherever it is not — that sentence belongs to the route.
  it('never claims a canonical sibling route exists', () => {
    expect(descriptionOf('createNested')).not.toContain('alias');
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
