import { HttpException } from '@nestjs/common';
import {
  And,
  ArrayContains,
  ArrayOverlap,
  Between,
  Column,
  Equal,
  ILike,
  In,
  IsNull,
  LessThanOrEqual,
  Like,
  ManyToMany,
  ManyToOne,
  MoreThanOrEqual,
  Not,
  RelationId,
} from 'typeorm';
import { describe, expect, it } from 'vitest';

import { DEFAULT_PAGE_SIZE } from '../constants.js';
import { JsonApiResourceField } from '../decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { JsonApiQueryParamsDto } from '../dto/json-api-query-params.dto.js';
import {
  buildFindManyOptions,
  buildFindOneOptions,
  buildOrder,
  buildRelations,
  buildSelect,
  buildWhere,
} from './json-api-query-params-to-typeorm.js';

const VALID_UUID = '00000000-0000-4000-8000-000000000000';

// Note: no base class — any class carrying TypeORM decorators plus
// `@JsonApiResource` works (introspection reads the metadata storage).
@JsonApiResource({ resourceType: 'profiles' })
class TestProfile {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  bio?: string;
}

@JsonApiResource({ resourceType: 'authors' })
class TestAuthor {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  name?: string;

  @ManyToOne(() => TestProfile)
  profile?: TestProfile;
}

@JsonApiResource({ resourceType: 'posts' })
class TestPost {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  title?: string;

  @Column('int')
  views?: number;

  @Column('jsonb')
  labels?: Record<string, unknown>;

  @Column('varchar', { length: 2, array: true, nullable: true })
  countries?: string[] | null;

  @ManyToOne(() => TestAuthor)
  author?: TestAuthor;
}

@JsonApiResource({ resourceType: 'nodes' })
class TestNode {
  @Column('uuid')
  id?: string;

  // Self-referential: `?include=parent` loops back to the root `nodes`.
  @ManyToOne(() => TestNode)
  parent?: TestNode;
}

// The query axes. `hidden` restricts the response and nothing else, while
// `filterable` / `sortable` restrict the query surface and nothing else.
@JsonApiResource({ resourceType: 'vaults' })
class TestVault {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  name?: string;

  // Unreadable one level down, to check that `include` is refused per segment.
  @ManyToOne(() => TestProfile)
  @JsonApiResourceField({ hidden: true })
  profile?: TestProfile;
}

@JsonApiResource({ resourceType: 'accounts' })
class TestAccount {
  @Column('uuid')
  id?: string;

  // Hidden from responses (the served text is derived from it), yet searching
  // inside it is what the column is for.
  @Column('jsonb')
  @JsonApiResourceField({ hidden: true })
  translations?: Record<string, unknown>;

  @Column('int')
  @JsonApiResourceField({ filterable: false })
  internalScore?: number;

  @Column('varchar')
  @JsonApiResourceField({ sortable: false })
  biography?: string;

  // Closed to the query surface as a whole: a dotted path must not reach through it.
  @ManyToOne(() => TestVault)
  @JsonApiResourceField({ filterable: false, sortable: false })
  vault?: TestVault;

  // Closed to the read surface: not serialized, and not includable either.
  @ManyToOne(() => TestProfile)
  @JsonApiResourceField({ hidden: true })
  profile?: TestProfile;
}

// One relationship for each place its linkage can come from.
@JsonApiResource({ resourceType: 'ledgers' })
class TestLedger {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  name?: string;

  // Mirrored by a column, which a `select` can name.
  @ManyToOne(() => TestAuthor)
  owner?: TestAuthor;

  @RelationId('owner')
  @Column('uuid')
  ownerId?: string;

  // Mirrored by a `@RelationId` alone, which only the full row loads.
  @ManyToOne(() => TestAuthor)
  auditor?: TestAuthor;

  @RelationId('auditor')
  auditorId?: string;

  @ManyToMany(() => TestAuthor)
  reviewers?: TestAuthor[];
}

// The `{ errors: [...] }` body a JsonApiHttpException carries.
const errorsOf = (error: unknown): Array<{ status?: string; code?: string; detail?: string; source?: unknown }> =>
  error instanceof HttpException
    ? ((
        error.getResponse() as { errors?: Array<{ status?: string; code?: string; detail?: string; source?: unknown }> }
      ).errors ?? [])
    : [];

describe('buildWhere', () => {
  it('returns a single empty group when no filter is given', () => {
    expect(buildWhere(undefined, TestPost)).toEqual([{}]);
  });

  it('maps a scalar to equality and coerces its type', () => {
    expect(buildWhere({ title: 'Hello' }, TestPost)).toEqual([{ title: 'Hello' }]);

    expect(buildWhere({ views: '10' }, TestPost)).toEqual([{ views: 10 }]);
  });

  it('maps operators to TypeORM FindOperators', () => {
    expect(buildWhere({ views: { $gte: '5' } }, TestPost)).toEqual([{ views: MoreThanOrEqual(5) }]);

    expect(buildWhere({ views: { $ne: '5' } }, TestPost)).toEqual([{ views: Not(5) }]);

    expect(buildWhere({ title: { $like: 'foo' } }, TestPost)).toEqual([{ title: Like('%foo%') }]);

    expect(buildWhere({ title: { $ilike: '%bar' } }, TestPost)).toEqual([{ title: ILike('%bar') }]);

    expect(buildWhere({ views: { $in: '1,2,3' } }, TestPost)).toEqual([{ views: In([1, 2, 3]) }]);

    expect(buildWhere({ views: { $between: '10,20' } }, TestPost)).toEqual([{ views: Between(10, 20) }]);

    expect(buildWhere({ title: { $isnull: 'true' } }, TestPost)).toEqual([{ title: IsNull() }]);

    expect(buildWhere({ title: { $isnull: 'false' } }, TestPost)).toEqual([{ title: Not(IsNull()) }]);
  });

  it('maps array operators to ArrayContains / ArrayOverlap on array columns', () => {
    expect(buildWhere({ countries: { $arrayContains: 'PE' } }, TestPost)).toEqual([
      { countries: ArrayContains(['PE']) },
    ]);

    expect(buildWhere({ countries: { $arrayOverlap: 'PE,VE' } }, TestPost)).toEqual([
      { countries: ArrayOverlap(['PE', 'VE']) },
    ]);
  });

  it('expresses the scope predicate: unrestricted OR contains, via $or + $isnull + $arrayContains', () => {
    expect(
      buildWhere(
        { $or: { 0: { countries: { $isnull: 'true' } }, 1: { countries: { $arrayContains: 'PE' } } } },
        TestPost
      )
    ).toEqual([{ countries: IsNull() }, { countries: ArrayContains(['PE']) }]);
  });

  it('throws a 422 for an array operator on a non-array column', () => {
    expect.assertions(1);

    try {
      buildWhere({ title: { $arrayContains: 'PE' } }, TestPost);
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(422);
    }
  });

  it('nests relation filters', () => {
    expect(buildWhere({ author: { name: 'Jane' } }, TestPost)).toEqual([{ author: { name: 'Jane' } }]);
  });

  // Every condition the client sends is part of the filter, so all the ones on
  // one field have to hold. Keeping only the last one used to answer rows the
  // client had excluded.
  describe('several conditions on one field', () => {
    it('keeps every operator, AND-ed', () => {
      expect(buildWhere({ views: { $gte: '18', $lte: '65' } }, TestPost)).toEqual([
        { views: And(MoreThanOrEqual(18), LessThanOrEqual(65)) },
      ]);
    });

    // No row can match, and that is the correct answer to this filter.
    it('keeps contradictory operators too', () => {
      expect(buildWhere({ views: { $gte: '65', $lte: '18' } }, TestPost)).toEqual([
        { views: And(MoreThanOrEqual(65), LessThanOrEqual(18)) },
      ]);
    });

    it('extends one And instead of nesting them', () => {
      expect(buildWhere({ views: { $gte: '1', $lte: '9', $ne: '5' } }, TestPost)).toEqual([
        { views: And(MoreThanOrEqual(1), LessThanOrEqual(9), Not(5)) },
      ]);
    });

    it('keeps a field spelled both nested and dotted', () => {
      expect(buildWhere({ author: { name: 'Jane' }, 'author.name': { $ne: 'John' } }, TestPost)).toEqual([
        { author: { name: And(Equal('Jane'), Not('John')) } },
      ]);
    });

    // `$isnull` is how the dialect matches NULL, so it combines like any other operator.
    it('combines $isnull with the other operators of the field', () => {
      expect(buildWhere({ title: { $isnull: 'false', $ne: 'Draft' } }, TestPost)).toEqual([
        { title: And(Not(IsNull()), Not('Draft')) },
      ]);
    });

    it('applies within each $or group', () => {
      expect(buildWhere({ $or: [{ views: { $gte: '1', $lte: '9' } }, { title: 'x' }] }, TestPost)).toEqual([
        { views: And(MoreThanOrEqual(1), LessThanOrEqual(9)) },
        { title: 'x' },
      ]);
    });
  });

  it('turns $or groups into top-level OR entries without an empty base', () => {
    expect(buildWhere({ $or: { 0: { title: 'A' }, 1: { views: { $gte: '5' } } } }, TestPost)).toEqual([
      { title: 'A' },
      { views: MoreThanOrEqual(5) },
    ]);
  });

  it('accepts $or groups in array form — what the Express query parser produces', () => {
    // `filter[$or][0][…]&filter[$or][1][…]` arrives as an array (qs numeric
    // keys), not an object; both forms must produce the same where.
    expect(buildWhere({ $or: [{ title: 'A' }, { views: { $gte: '5' } }] }, TestPost)).toEqual([
      { title: 'A' },
      { views: MoreThanOrEqual(5) },
    ]);
  });

  describe('conditions next to $or groups', () => {
    it('hold in every group', () => {
      expect(buildWhere({ title: 'A', $or: [{ views: '1' }, { views: '2' }] }, TestPost)).toEqual([
        { title: 'A', views: 1 },
        { title: 'A', views: 2 },
      ]);
    });

    it('are kept when a group filters the same field', () => {
      expect(buildWhere({ views: { $gte: '5' }, $or: [{ views: { $lte: '9' } }, { title: 'A' }] }, TestPost)).toEqual([
        { views: And(LessThanOrEqual(9), MoreThanOrEqual(5)) },
        { title: 'A', views: MoreThanOrEqual(5) },
      ]);
    });

    it('are kept when a group filters the same relation', () => {
      expect(
        buildWhere({ author: { id: VALID_UUID }, $or: [{ 'author.name': 'Jane' }, { title: 'A' }] }, TestPost)
      ).toEqual([{ author: { id: VALID_UUID, name: 'Jane' } }, { title: 'A', author: { id: VALID_UUID } }]);
    });

    it('stand alone when no group has a condition', () => {
      for (const $or of [[], [{}], {}]) {
        expect(buildWhere({ title: 'A', $or }, TestPost)).toEqual([{ title: 'A' }]);
      }
    });
  });

  it('throws a 422 for a malformed UUID on a uuid column', () => {
    expect.assertions(1);

    try {
      buildWhere({ id: 'not-a-uuid' }, TestPost);
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(422);
    }
  });

  it('accepts a valid UUID on a uuid column', () => {
    expect(buildWhere({ id: VALID_UUID }, TestPost)).toEqual([{ id: VALID_UUID }]);
  });

  it('throws a 400 for a filter on an unknown field (target or nested relation)', () => {
    expect.assertions(2);

    for (const filter of [{ nope: 'x' }, { author: { nope: 'x' } }]) {
      try {
        buildWhere(filter, TestPost);
      } catch (error) {
        expect(error instanceof HttpException && error.getStatus()).toBe(400);
      }
    }
  });

  it('throws a 400 for a filter on a field the resource declares `filterable: false`', () => {
    expect.assertions(3);

    try {
      buildWhere({ internalScore: '10' }, TestAccount);
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(400);

      // Same shape and `source.parameter` convention as an unknown field: to a
      // client, a field the resource declines to expose and one it does not have
      // are the same answer.
      expect(errorsOf(error)[0]).toMatchObject({ status: '400', code: 'badRequest' });

      expect(errorsOf(error)[0]?.source).toEqual({ parameter: 'filter[internalScore]' });
    }
  });

  it('throws a 400 for a value or an operator placed directly on a relation', () => {
    // Both used to pass validation and reach TypeORM, which walks the string as an
    // object of properties: EntityPropertyNotFoundError, surfaced as a 500.
    for (const filter of [{ author: 'a1' }, { author: { $in: 'a1' } }, { 'author.profile': 'p1' }]) {
      expect(() => buildWhere(filter, TestPost)).toThrow(HttpException);

      try {
        buildWhere(filter, TestPost);
      } catch (error) {
        const [issue] = errorsOf(error);

        expect(issue.status).toBe('400');

        expect(issue.detail).toContain('is a relation of this resource');
      }
    }
  });

  it('throws a 400 for a relation shape inside an $or group', () => {
    expect(() => buildWhere({ $or: [{ author: 'a1' }] }, TestPost)).toThrow(HttpException);
  });

  it('throws a 400 for an object under a column that is not a group of operators', () => {
    expect.assertions(3);

    // The real shape of this: a client that encoded the `$` twice, so `$between`
    // arrived as `%2524between` and decoded once into this literal key.
    try {
      buildWhere({ views: { '%24between': '1,2' } }, TestPost);
    } catch (error) {
      const [issue] = errorsOf(error);

      expect(issue.status).toBe('400');

      expect(issue.detail).toContain('is a field of this resource');

      // Naming the keys back is what makes the query diagnosable client-side.
      expect(issue.detail).toContain('"%24between"');
    }
  });

  it('holds the rule on a jsonb column, which used to compare the whole document', () => {
    // Silently matched nothing before; `$valueInAnyKey*` is the supported way in.
    expect(() => buildWhere({ labels: { es: 'hola' } }, TestPost)).toThrow(HttpException);
  });

  it('still accepts every shape the dialect does define', () => {
    expect(buildWhere({ title: 'Hello' }, TestPost)).toEqual([{ title: 'Hello' }]);

    expect(buildWhere({ 'author.name': 'Jane' }, TestPost)).toEqual([{ author: { name: 'Jane' } }]);

    expect(buildWhere({ author: { name: 'Jane' } }, TestPost)).toEqual([{ author: { name: 'Jane' } }]);
  });

  it('throws a 400 for a filter reaching through a non-filterable relation', () => {
    expect.assertions(2);

    try {
      buildWhere({ vault: { name: 'x' } }, TestAccount);
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(400);

      // Reported at the refused segment, not at the leaf.
      expect(errorsOf(error)[0]?.source).toEqual({ parameter: 'filter[vault]' });
    }
  });

  it('keeps filtering a merely `hidden` field', () => {
    const where = buildWhere({ translations: { $valueInAnyKeyIlike: 'x' } }, TestAccount);

    expect(where).toHaveLength(1);

    expect(where[0]).toHaveProperty('translations');
  });

  it('throws a 422 when $valueInAnyKey* targets a non-jsonb column', () => {
    expect.assertions(1);

    try {
      buildWhere({ title: { $valueInAnyKeyIlike: 'x' } }, TestPost);
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(422);
    }
  });

  it('throws a 422 when a LIKE/comparison operator targets a jsonb column', () => {
    expect.assertions(1);

    try {
      buildWhere({ labels: { $ilike: 'x' } }, TestPost);
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(422);
    }
  });

  it('accepts $valueInAnyKey* on a jsonb column', () => {
    const where = buildWhere({ labels: { $valueInAnyKeyIlike: 'x' } }, TestPost);

    expect(where).toHaveLength(1);

    expect(where[0]).toHaveProperty('labels');
  });
});

describe('buildOrder', () => {
  it('returns undefined when no sort is given', () => {
    expect(buildOrder(TestPost)).toBeUndefined();
  });

  it('parses ascending and descending fields', () => {
    expect(buildOrder(TestPost, '-views,title')).toEqual({ views: 'DESC', title: 'ASC' });
  });

  it('nests a sort over a relation column', () => {
    expect(buildOrder(TestPost, 'author.name')).toEqual({ author: { name: 'ASC' } });
  });

  it('throws a 400 for an unknown or non-column sort field', () => {
    expect.assertions(2);

    for (const sort of ['doesNotExist', 'author']) {
      try {
        buildOrder(TestPost, sort);
      } catch (error) {
        expect(error instanceof HttpException && error.getStatus()).toBe(400);
      }
    }
  });

  it('throws a 400 for a sort on a field the resource declares `sortable: false`', () => {
    expect.assertions(3);

    try {
      buildOrder(TestAccount, 'biography');
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(400);

      expect(errorsOf(error)[0]).toMatchObject({ status: '400', code: 'badRequest' });

      expect(errorsOf(error)[0]?.source).toEqual({ parameter: 'sort' });
    }
  });

  it('throws a 400 for a sort reaching through a non-sortable relation', () => {
    expect.assertions(1);

    try {
      buildOrder(TestAccount, 'vault.name');
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(400);
    }
  });

  it('keeps sorting by a merely `hidden` field', () => {
    expect(buildOrder(TestAccount, '-translations')).toEqual({ translations: 'DESC' });
  });
});

describe('buildRelations', () => {
  it('returns undefined when no include is given', () => {
    expect(buildRelations(TestPost)).toBeUndefined();
  });

  it('maps a known relation', () => {
    expect(buildRelations(TestPost, 'author')).toEqual({ author: true });
  });

  it('builds nested relation paths', () => {
    expect(buildRelations(TestPost, 'author.profile')).toEqual({ author: { profile: true } });
  });

  it('follows a path that returns to a type it has been through', () => {
    expect(buildRelations(TestNode, 'parent')).toEqual({ parent: true });

    expect(buildRelations(TestNode, 'parent.parent.parent')).toEqual({ parent: { parent: { parent: true } } });
  });

  it('throws a 400 for a path that chains more relationships than it supports', () => {
    expect.assertions(2);

    try {
      buildRelations(TestNode, 'parent,parent.parent.parent.parent');
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(400);

      expect(errorsOf(error)).toEqual([
        expect.objectContaining({
          detail: '"parent.parent.parent.parent" chains more than 3 relationships.',
          source: { parameter: 'include' },
        }),
      ]);
    }
  });

  it('throws a 400 for an unknown relation path', () => {
    expect.assertions(2);

    for (const include of ['author,unknown', 'unknown']) {
      try {
        buildRelations(TestPost, include);
      } catch (error) {
        expect(error instanceof HttpException && error.getStatus()).toBe(400);
      }
    }
  });

  it('refuses an unreadable relation, indistinguishably from an unknown one', () => {
    expect.assertions(3);

    try {
      buildRelations(TestAccount, 'profile');
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(400);

      const [issue] = errorsOf(error);

      // Same wording as an unknown path: which of the two it was is not disclosed.
      expect(issue.detail).toContain('"profile" is not an includable relation path');

      expect(issue.source).toEqual({ parameter: 'include' });
    }
  });

  it('refuses a path reaching through a readable relation into an unreadable one', () => {
    expect.assertions(2);

    // The first segment is fine on its own...
    expect(buildRelations(TestAccount, 'vault')).toEqual({ vault: true });

    // ...but it is not a way to reach what `vaults` declines to serve.
    try {
      buildRelations(TestAccount, 'vault.profile');
    } catch (error) {
      expect(error instanceof HttpException && error.getStatus()).toBe(400);
    }
  });
});

describe('buildSelect', () => {
  it('returns undefined when the resource type has no requested fields', () => {
    expect(buildSelect(TestPost)).toBeUndefined();

    expect(buildSelect(TestPost, { authors: ['name'] })).toBeUndefined();
  });

  it('narrows to the id plus the requested columns', () => {
    expect(buildSelect(TestPost, { posts: ['title'] })).toEqual({ id: true, title: true });
  });

  it('falls back to the full row when a requested field has no backing column', () => {
    // Computed attributes (and unknown names) cannot narrow the SQL select —
    // their source columns are unknowable here — so the serializer applies
    // the sparse fieldset over the fully loaded row instead.
    expect(buildSelect(TestPost, { posts: ['title', 'computedField'] })).toBeUndefined();
  });

  it('stays narrow for a relationship whose linkage comes from the loaded relation', () => {
    expect(buildSelect(TestPost, { posts: ['title', 'author'] })).toEqual({ id: true, title: true });

    expect(buildSelect(TestLedger, { ledgers: ['name', 'reviewers'] })).toEqual({ id: true, name: true });
  });

  it('adds the column a to-one relationship reads its linkage from', () => {
    expect(buildSelect(TestLedger, { ledgers: ['name', 'owner'] })).toEqual({ id: true, name: true, ownerId: true });
  });

  it('falls back to the full row for a relationship whose `@RelationId` has no column', () => {
    expect(buildSelect(TestLedger, { ledgers: ['name', 'auditor'] })).toBeUndefined();
  });
});

describe('buildFindManyOptions', () => {
  it('defaults to page 1 with the default page size', () => {
    expect(buildFindManyOptions(TestPost, new JsonApiQueryParamsDto())).toEqual({
      where: [{}],
      skip: 0,
      take: DEFAULT_PAGE_SIZE,
    });
  });

  it('translates explicit page number and size', () => {
    const dto = new JsonApiQueryParamsDto();

    dto.page = { number: 3, size: 10 };

    expect(buildFindManyOptions(TestPost, dto)).toEqual({ where: [{}], skip: 20, take: 10 });
  });

  it('clamps page number and size to at least 1', () => {
    const lowNumber = new JsonApiQueryParamsDto();

    lowNumber.page = { number: 0, size: 10 };

    expect(buildFindManyOptions(TestPost, lowNumber)).toEqual({ where: [{}], skip: 0, take: 10 });

    const lowSize = new JsonApiQueryParamsDto();

    lowSize.page = { number: 1, size: 0 };

    expect(buildFindManyOptions(TestPost, lowSize)).toEqual({ where: [{}], skip: 0, take: 1 });
  });

  it('assembles filter, sort, include and fields together', () => {
    const dto = new JsonApiQueryParamsDto();

    dto.filter = { title: 'Hello' };

    dto.sort = '-views';

    dto.include = 'author';

    dto.fields = { posts: ['title'] };

    const options = buildFindManyOptions(TestPost, dto);

    expect(options.where).toEqual([{ title: 'Hello' }]);

    expect(options.order).toEqual({ views: 'DESC' });

    expect(options.relations).toEqual({ author: true });

    // ordered columns are force-selected so the sort is not silently dropped
    expect(options.select).toEqual({ id: true, title: true, views: true });
  });
});

describe('buildFindOneOptions', () => {
  it('returns a single empty where group with no params', () => {
    expect(buildFindOneOptions(TestPost, {})).toEqual({ where: [{}] });
  });

  it('honors include and fields', () => {
    expect(buildFindOneOptions(TestPost, { include: 'author', fields: { posts: ['title'] } })).toEqual({
      where: [{}],
      relations: { author: true },
      select: { id: true, title: true },
    });
  });
});
