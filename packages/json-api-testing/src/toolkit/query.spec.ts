import qs from 'qs';
import { describe, expect, it } from 'vitest';

import { parseFilterParameters } from '@elegantech/json-api-core';

import { jsonApiQuery, type JsonApiQuery } from './query.js';

/**
 * Parses the produced query string exactly like Express' extended query parser (default `qs` options).
 */
const roundTrip = (query: JsonApiQuery): unknown => qs.parse(jsonApiQuery(query).slice(1));

describe('jsonApiQuery', () => {
  it('returns an empty string for empty queries', () => {
    expect(jsonApiQuery({})).toBe('');
  });

  it('serializes with bracket notation and literal structural characters', () => {
    expect(jsonApiQuery({ page: { number: 2 } })).toBe('?page[number]=2');

    expect(jsonApiQuery({ filter: { age: { $gte: 1 } } })).toBe('?filter[age][gte]=1');

    expect(jsonApiQuery({ filter: { author: { name: { $ilike: 'jane' } } } })).toBe('?filter[author.name][ilike]=jane');

    expect(jsonApiQuery({ filter: { $or: [{ a: 1 }, { author: { name: 'Jane' } }] } })).toBe(
      '?filter[or][0][a]=1&filter[or][1][author.name]=Jane'
    );

    expect(jsonApiQuery({ fields: { users: ['name', 'email'] } })).toBe('?fields[users]=name,email');
  });

  it('percent-encodes keys and values', () => {
    expect(jsonApiQuery({ filter: { name: 'John & Jane' } })).toBe('?filter[name]=John%20%26%20Jane');

    expect(jsonApiQuery({ filter: { 'first name': 'Ann' } })).toBe('?filter[first%20name]=Ann');
  });

  it('round-trips scalar filters and pagination through qs', () => {
    expect(roundTrip({ filter: { name: 'John Doe', active: true }, page: { number: 2, size: 10 } })).toEqual({
      filter: { name: 'John Doe', active: 'true' },
      page: { number: '2', size: '10' },
    });
  });

  it('round-trips operator maps, including comma-joined array operators', () => {
    expect(
      roundTrip({
        filter: {
          age: { $gte: 18, $lt: 65 },
          tags: { $in: ['a', 'b'] },
          score: { $between: [1, 100] },
          deletedAt: { $isnull: true },
        },
      })
    ).toEqual({
      filter: {
        age: { gte: '18', lt: '65' },
        tags: { in: 'a,b' },
        score: { between: '1,100' },
        deletedAt: { isnull: 'true' },
      },
    });
  });

  it('round-trips $or groups with numeric indices', () => {
    expect(
      roundTrip({
        filter: {
          $or: [{ status: 'active' }, { role: { $eq: 'admin' } }],
          countryCode: 'PE',
        },
      })
    ).toEqual({
      filter: {
        or: [{ status: 'active' }, { role: { eq: 'admin' } }],
        countryCode: 'PE',
      },
    });
  });

  it('round-trips nested relation filters', () => {
    expect(roundTrip({ filter: { author: { name: { $ilike: '%bob%' } } } })).toEqual({
      filter: { 'author.name': { ilike: '%bob%' } },
    });
  });

  it('writes a filter the dialect reads back as it was', () => {
    const filter = {
      status: 'active',
      gte: { $gte: '1' },
      author: { name: { $ilike: 'jane' }, in: 'x' },
      $or: [{ lang: 'en' }, { author: { id: { $in: 'a,b' } } }],
    };

    const parsed = roundTrip({ filter }) as { filter: Record<string, unknown> };

    expect(parseFilterParameters(parsed.filter)).toEqual({ filter, errors: [] });
  });

  it('round-trips sort, include and sparse fieldsets', () => {
    expect(
      roundTrip({
        sort: ['-createdAt', 'name'],
        include: ['author', 'comments.author'],
        fields: { users: ['name', 'email'], articles: 'title' },
      })
    ).toEqual({
      sort: '-createdAt,name',
      include: 'author,comments.author',
      fields: { users: 'name,email', articles: 'title' },
    });
  });

  it('accepts scalar sort and include values', () => {
    expect(jsonApiQuery({ sort: '-createdAt', include: 'author' })).toBe('?sort=-createdAt&include=author');
  });
});
