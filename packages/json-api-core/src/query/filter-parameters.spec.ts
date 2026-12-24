import { describe, expect, it } from 'vitest';

import { formatFilterParameter, parseFilterParameters } from './filter-parameters.js';

const LEGACY = { legacyNames: true };

/**
 * The error for each parameter that is not accepted, as `[parameter, detail]`.
 */
const refusals = (parameters: Record<string, unknown>, options = {}): [string, string][] =>
  parseFilterParameters(parameters, options).errors.map(({ parameter, detail }) => [parameter, detail]);

const pathOf = (length: number): string => Array.from({ length }, () => 'a').join('.');

describe('formatFilterParameter', () => {
  it('writes a path and an operator the way a URL spells them', () => {
    expect(formatFilterParameter(['name'])).toBe('filter[name]');

    expect(formatFilterParameter(['author', 'name'])).toBe('filter[author.name]');

    expect(formatFilterParameter(['author', 'name'], '$ilike')).toBe('filter[author.name][ilike]');

    expect(formatFilterParameter(['author', 'name'], 'ilike')).toBe('filter[author.name][ilike]');
  });
});

// Each input is what `qs` makes of the URL in the title.
describe('parseFilterParameters', () => {
  it.each([
    ['filter[status]=active', { status: 'active' }, { status: 'active' }],
    ['filter[age][gte]=18', { age: { gte: '18' } }, { age: { $gte: '18' } }],
    ['filter[age][gte]=18&filter[age][lte]=65', { age: { gte: '18', lte: '65' } }, { age: { $gte: '18', $lte: '65' } }],
    ['filter[author.name]=Jane', { 'author.name': 'Jane' }, { author: { name: 'Jane' } }],
    [
      'filter[author.company.name][ilike]=a',
      { 'author.company.name': { ilike: 'a' } },
      { author: { company: { name: { $ilike: 'a' } } } },
    ],
    [
      'filter[author.name]=Jane&filter[author.age][gte]=18',
      { 'author.name': 'Jane', 'author.age': { gte: '18' } },
      { author: { name: 'Jane', age: { $gte: '18' } } },
    ],
    ['filter[tags][in][]=a&filter[tags][in][]=b', { tags: { in: ['a', 'b'] } }, { tags: { $in: ['a', 'b'] } }],
  ])('reads %s', (_url, parameters, filter) => {
    expect(parseFilterParameters(parameters)).toEqual({ filter, errors: [] });
  });

  it('gives nothing for no parameters', () => {
    expect(parseFilterParameters({})).toEqual({ filter: {}, errors: [] });
  });

  it('leaves its input as it was', () => {
    const parameters = { 'author.name': { ilike: 'a' }, or: [{ status: 'active' }] };

    const copy = structuredClone(parameters);

    parseFilterParameters(parameters);

    expect(parameters).toEqual(copy);
  });

  describe('groups', () => {
    it('reads the groups next to the base condition', () => {
      expect(
        parseFilterParameters({
          lang: 'es',
          or: [{ status: 'active' }, { 'author.name': { ilike: 'jane' }, views: { gte: '5' } }],
        })
      ).toEqual({
        filter: {
          lang: 'es',
          $or: [{ status: 'active' }, { author: { name: { $ilike: 'jane' } }, views: { $gte: '5' } }],
        },
        errors: [],
      });
    });

    // `qs` gives an object instead of an array once an index is past its `arrayLimit`.
    it('reads groups keyed by index', () => {
      expect(parseFilterParameters({ or: { 0: { status: 'a' }, 25: { status: 'b' } } }).filter).toEqual({
        $or: [{ status: 'a' }, { status: 'b' }],
      });
    });

    it('names the group in the errors', () => {
      expect(refusals({ or: [{ status: 'a' }, { author: { name: 'b' } }] })).toEqual([
        ['filter[or][1][author][name]', expect.stringContaining('"filter[or][1][author.name]"')],
      ]);
    });
  });

  describe('names that are also operators', () => {
    it('tells them apart by their position', () => {
      expect(parseFilterParameters({ gte: { gte: '18' }, in: 'x', 'author.in': 'y' })).toEqual({
        filter: { gte: { $gte: '18' }, in: 'x', author: { in: 'y' } },
        errors: [],
      });
    });

    it.each([
      ['filter[or]=x', { or: 'x' }, { or: 'x' }],
      ['filter[or][eq]=x', { or: { eq: 'x' } }, { or: { $eq: 'x' } }],
      ['filter[or.name]=x', { 'or.name': 'x' }, { or: { name: 'x' } }],
      ['filter[or]=x&filter[or]=y', { or: ['x', 'y'] }, { or: ['x', 'y'] }],
      ['filter[or][0][or]=x', { or: [{ or: 'x' }] }, { $or: [{ or: 'x' }] }],
      ['filter[or][0][gte]=x', { or: [{ gte: 'x' }] }, { $or: [{ gte: 'x' }] }],
      [
        'filter[or][0][name]=x&filter[or][eq]=y',
        { or: { 0: { name: 'x' }, eq: 'y' } },
        { or: { $eq: 'y' }, $or: [{ name: 'x' }] },
      ],
    ])('reads %s', (_url, parameters, filter) => {
      expect(parseFilterParameters(parameters)).toEqual({ filter, errors: [] });
    });
  });

  describe('what qs merges', () => {
    // Which one comes first in the URL changes the order of the list.
    it.each([
      ['filter[age]=20&filter[age][ne]=30', ['20', { ne: '30' }]],
      ['filter[age][ne]=30&filter[age]=20', [{ ne: '30' }, '20']],
    ])('keeps both conditions of %s', (_url, age) => {
      expect(parseFilterParameters({ age })).toEqual({ filter: { age: { $eq: '20', $ne: '30' } }, errors: [] });
    });

    it('reads a list longer than its arrayLimit as a list', () => {
      const values = Array.from({ length: 25 }, (_, index) => `v${index}`);

      expect(parseFilterParameters({ tags: { in: { ...values } } }).filter).toEqual({ tags: { $in: values } });
    });
  });

  describe('names the specification does not allow', () => {
    it.each([
      ['filter[age][$gte]', { age: { $gte: '18' } }, 'filter[age][gte]'],
      ['filter[author][name]', { author: { name: 'x' } }, 'filter[author.name]'],
      ['filter[author][name][$ilike]', { author: { name: { $ilike: 'x' } } }, 'filter[author.name][ilike]'],
      ['filter[author][name][ilike]', { author: { name: { ilike: 'x' } } }, 'filter[author.name][ilike]'],
      ['filter[$or][0][status]', { $or: [{ status: 'x' }] }, 'filter[or][0][status]'],
      [
        'filter[$or][0][author][company][name][$ilike]',
        // Past the `depth` of `qs`, which is 5 by default.
        { $or: [{ author: { company: { name: { '[$ilike]': 'x' } } } }] },
        'filter[or][0][author.company.name][ilike]',
      ],
    ])('refuses %s with the right spelling', (parameter, parameters, rightName) => {
      expect(refusals(parameters)).toEqual([[parameter, expect.stringContaining(`"${rightName}"`)]]);
    });

    // The client may have meant an operator or a field of a relation, and nothing here can tell which.
    it('lists the operators when the second brackets name none', () => {
      expect(refusals({ age: { atLeast: '18' } })).toEqual([
        [
          'filter[age][atLeast]',
          expect.stringMatching(
            /^"atLeast" is not an operator: eq, ne,.* If it is a field of a relation, .*"filter\[age\.atLeast\]"/
          ),
        ],
      ]);
    });

    it.each([
      ['an operator without a field', 'filter[$gte]', { $gte: '1' }],
      ['an operator that does not exist', 'filter[name][$regexp]', { name: { $regexp: 'x' } }],
      ['a group that is not one', 'filter[$or]', { $or: 'x' }],
      ['an empty name', 'filter[author..name]', { 'author..name': 'x' }],
      ['a name that starts with a reserved character', 'filter[_]', { _: 'x' }],
      ['a name that ends with one', 'filter[name-]', { 'name-': 'x' }],
      ['a prototype key', 'filter[__proto__.name]', { '__proto__.name': 'x' }],
      ['a double-encoded operator', 'filter[age][%24gte]', { age: { '%24gte': '1' } }],
    ])('refuses %s', (_what, parameter, parameters) => {
      const expected = [[parameter, expect.stringContaining('is not a legal name')]];

      expect(refusals(parameters)).toEqual(expected);

      expect(refusals(parameters, LEGACY)).toEqual(expected);
    });

    // Validation pipes drop some of these members from any object, so a filter by one would be lost on the way to the
    // query.
    it.each([
      'constructor',
      'toString',
      'author.constructor',
      'constructor.name',
      'prototype',
      'author.prototype',
      'prototype.id',
    ])('refuses %s', (path) => {
      const expected = [[`filter[${path}]`, expect.stringContaining('cannot be the name')]];

      expect(refusals({ [path]: 'x' })).toEqual(expected);

      expect(refusals({ [path]: 'x' }, LEGACY)).toEqual(expected);
    });

    it('refuses a path of more than 20 names', () => {
      expect(refusals({ [pathOf(20)]: 'x' })).toEqual([]);

      for (const length of [21, 5000]) {
        const path = pathOf(length);

        const expected = [[`filter[${path}]`, expect.stringContaining(`up to 20 names, and this one has ${length}`)]];

        expect(refusals({ [path]: 'x' })).toEqual(expected);

        expect(refusals({ [path]: 'x' }, LEGACY)).toEqual(expected);
      }
    });

    it.each(['first name', 'first-name', 'first_name', 'año', '1st', 'x'])('takes the legal name %s', (name) => {
      expect(parseFilterParameters({ [name]: 'x' })).toEqual({ filter: { [name]: 'x' }, errors: [] });
    });

    it('reports every parameter, and keeps the ones without an error', () => {
      const { filter, errors } = parseFilterParameters({ age: { $gte: '18' }, author: { name: 'x' }, status: 'a' });

      expect(errors.map(({ parameter }) => parameter)).toEqual(['filter[age][$gte]', 'filter[author][name]']);

      expect(filter).toEqual({ status: 'a' });
    });
  });

  describe('conditions that do not fit together', () => {
    it.each([
      ['one operator twice', { age: ['20', { eq: '30' }] }],
      ['a relation that is also compared', { author: 'x', 'author.name': 'y' }],
      ['a relation that is also compared, in the other order', { 'author.name': 'y', author: 'x' }],
      ['a relation that also has an operator', { author: { in: 'x' }, 'author.name': 'y' }],
    ])('refuses %s', (_what, parameters) => {
      expect(refusals(parameters)).toEqual([[expect.any(String), expect.stringContaining('rules this one out')]]);
    });
  });

  describe('with legacyNames', () => {
    it.each([
      ['filter[author][name]=x', { author: { name: 'x' } }, { author: { name: 'x' } }],
      ['filter[day][$between]=a,b', { day: { $between: 'a,b' } }, { day: { $between: 'a,b' } }],
      ['filter[author][id][$in]=a,b', { author: { id: { $in: 'a,b' } } }, { author: { id: { $in: 'a,b' } } }],
      ['filter[author.company][name]=x', { 'author.company': { name: 'x' } }, { author: { company: { name: 'x' } } }],
      ['filter[$or][0][author][name]=x', { $or: [{ author: { name: 'x' } }] }, { $or: [{ author: { name: 'x' } }] }],
      [
        'filter[$or][0][author][company][name][$ilike]=x',
        { $or: [{ author: { company: { name: { '[$ilike]': 'x' } } } }] },
        { $or: [{ author: { company: { name: { $ilike: 'x' } } } }] },
      ],
      ['filter[or][name]=x', { or: { name: 'x' } }, { or: { name: 'x' } }],
    ])('reads %s', (_url, parameters, filter) => {
      expect(parseFilterParameters(parameters, LEGACY)).toEqual({ filter, errors: [] });
    });

    it('reads the new names the same way', () => {
      const parameters = {
        gte: { gte: '1' },
        'author.name': { ilike: 'x' },
        or: [{ status: 'a' }, { 'author.age': { gte: '18' } }],
      };

      expect(parseFilterParameters(parameters, LEGACY)).toEqual(parseFilterParameters(parameters));
    });

    it('reads both forms in one request', () => {
      expect(
        parseFilterParameters(
          {
            author: { name: 'x' },
            'author.id': { in: 'a,b' },
            day: { $gte: 'a', lte: 'b' },
            $or: [{ status: { $eq: 'a' } }],
            or: [{ status: { eq: 'b' } }],
          },
          LEGACY
        )
      ).toEqual({
        filter: {
          author: { name: 'x', id: { $in: 'a,b' } },
          day: { $gte: 'a', $lte: 'b' },
          $or: [{ status: { $eq: 'a' } }, { status: { $eq: 'b' } }],
        },
        errors: [],
      });
    });

    it('reads the last brackets as an operator whenever they name one', () => {
      expect(parseFilterParameters({ author: { in: 'x' } }, LEGACY).filter).toEqual({ author: { $in: 'x' } });

      expect(parseFilterParameters({ 'author.in': 'x' }, LEGACY).filter).toEqual({ author: { in: 'x' } });
    });

    it('refuses one operator sent in both forms', () => {
      expect(refusals({ age: { $gte: '18', gte: '20' } }, LEGACY)).toEqual([
        ['filter[age][gte]', expect.stringContaining('takes each operator once')],
      ]);
    });
  });
});
