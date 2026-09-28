import 'reflect-metadata';
import { Column, Entity, FindOperator, LessThan, ManyToOne, MoreThan, Not, PrimaryGeneratedColumn } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { buildFindManyOptions } from './json-api-query-params-to-typeorm.js';
import { scopeWhere } from './scope-where.js';

interface IRow {
  kind: string;
  name: string;
  owner: string;
  age: number;
  profile: { id: string; name: string };
}

const scope = { kind: 'staff' };

/**
 * The type and operands of a `FindOperator`, readable in an assertion: `And(Equal('a'), Equal('b'))` becomes `['and',
 * [['equal', 'a'], ['equal', 'b']]]`.
 */
const describeOperator = (value: unknown): unknown => {
  if (!(value instanceof FindOperator)) {
    return value;
  }

  const operator = value as FindOperator<unknown>;

  const operands: unknown = operator.value;

  return [operator.type, Array.isArray(operands) ? operands.map((operand) => describeOperator(operand)) : operands];
};

describe('scopeWhere', () => {
  it('is the scope alone when the client filters nothing', () => {
    expect(scopeWhere<IRow>(undefined, scope)).toEqual({ kind: 'staff' });
  });

  // TypeORM reads an empty branch list as no condition at all.
  it('turns an empty branch list into the scope instead of no condition', () => {
    expect(scopeWhere<IRow>([], scope)).toEqual({ kind: 'staff' });
  });

  it('adds the scope to a single condition', () => {
    expect(scopeWhere<IRow>({ name: 'Ana' }, scope)).toEqual({ name: 'Ana', kind: 'staff' });
  });

  it('adds the scope to every branch of an OR, so no branch escapes it', () => {
    expect(scopeWhere<IRow>([{ name: 'Ana' }, { owner: 'x' }], scope)).toEqual([
      { name: 'Ana', kind: 'staff' },
      { owner: 'x', kind: 'staff' },
    ]);
  });

  // "Scope wins" would answer every staff row to a client that asked for customers.
  it('requires both when the client constrains the same column', () => {
    const where = scopeWhere<IRow>({ kind: 'customer' }, scope) as Record<string, unknown>;

    expect(describeOperator(where.kind)).toEqual([
      'and',
      [
        ['equal', 'customer'],
        ['equal', 'staff'],
      ],
    ]);
  });

  it('combines operators on the same column instead of keeping one', () => {
    const where = scopeWhere<IRow>({ age: MoreThan(18) }, { age: LessThan(65) }) as Record<string, unknown>;

    expect(describeOperator(where.age)).toEqual([
      'and',
      [
        ['moreThan', 18],
        ['lessThan', 65],
      ],
    ]);
  });

  it("extends the client's And instead of nesting another one", () => {
    const { where } = buildFindManyOptions(ScopeLog, { filter: { kind: { $gte: 'a', $lte: 'm' } } });

    const [branch] = scopeWhere(where, { kind: Not('b') }) as Record<string, unknown>[];

    expect(describeOperator(branch?.kind)).toEqual([
      'and',
      [
        ['moreThanOrEqual', 'a'],
        ['lessThanOrEqual', 'm'],
        ['not', 'b'],
      ],
    ]);
  });

  // Replacing the relation's condition would drop the client's `name` and answer every row of the profile.
  it('keeps the client condition on a relation the scope also constrains', () => {
    expect(scopeWhere<IRow>({ profile: { name: 'Ana' } }, { profile: { id: 'p-1' } })).toEqual({
      profile: { name: 'Ana', id: 'p-1' },
    });
  });

  // One object cannot hold a relation's nested condition and an operator on the relation itself.
  it("keeps the scope's condition where the two cannot be combined", () => {
    const relationIsSet = MoreThan('') as unknown as IRow['profile'];

    expect(scopeWhere<IRow>({ profile: { name: 'Ana' } }, { profile: relationIsSet })).toEqual({
      profile: relationIsSet,
    });
  });

  it('leaves its arguments untouched', () => {
    const where = { profile: { name: 'Ana' } };

    const relationScope = { profile: { id: 'p-1' } };

    scopeWhere<IRow>(where, relationScope);

    expect(where).toEqual({ profile: { name: 'Ana' } });

    expect(relationScope).toEqual({ profile: { id: 'p-1' } });
  });
});

@Entity('scope_profiles')
class ScopeProfile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('varchar')
  name!: string;
}

@Entity('scope_logs')
class ScopeLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('varchar')
  kind!: string;

  @ManyToOne(() => ScopeProfile)
  profile!: ScopeProfile;
}

describe('scopeWhere over what the filter dialect builds', () => {
  it('scopes the base condition and every $or group', () => {
    const { where } = buildFindManyOptions(ScopeLog, {
      filter: { profile: { name: 'Ana' }, $or: [{ kind: 'a' }, { kind: 'b' }] },
    });

    expect(scopeWhere(where, { profile: { id: 'p-1' } })).toEqual([
      { profile: { name: 'Ana', id: 'p-1' } },
      { kind: 'a', profile: { id: 'p-1' } },
      { kind: 'b', profile: { id: 'p-1' } },
    ]);
  });
});
