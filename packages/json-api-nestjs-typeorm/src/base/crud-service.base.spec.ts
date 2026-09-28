import 'reflect-metadata';
import {
  Column,
  Entity,
  type EntityManager,
  type FindManyOptions,
  type FindOneOptions,
  type FindOptionsWhere,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { describe, expect, it, vi } from 'vitest';

// Through `#/` like the base itself, so both read the same decorator's metadata.
import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

import { CrudServiceBase } from './crud-service.base.js';

@Entity('scoped_accounts')
@JsonApiResource({ resourceType: 'scoped-accounts' })
class ScopedAccount {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('varchar')
  kind!: string;

  @Column('varchar')
  name!: string;
}

const ACCOUNT_ID = '0192f0c2-0000-7000-8000-000000000001';

/**
 * An `EntityManager` that finds nothing and records the options each read receives.
 */
const recordingManager = () => {
  const findAndCount = vi.fn(
    async (_entity: unknown, _options: FindManyOptions): Promise<[ScopedAccount[], number]> => [[], 0]
  );

  const findOneOrFail = vi.fn(
    async (_entity: unknown, _options: FindOneOptions): Promise<ScopedAccount> => new ScopedAccount()
  );

  const manager = {
    findAndCount,
    findOneOrFail,
    connection: { getMetadata: () => ({ deleteDateColumn: undefined }) },
  } as unknown as EntityManager;

  return { manager, findAndCount, findOneOrFail };
};

class StaffAccountsService extends CrudServiceBase<ScopedAccount> {
  constructor(entityManager: EntityManager) {
    super(entityManager, ScopedAccount);
  }

  protected override collectionScope(): FindOptionsWhere<ScopedAccount> {
    return { kind: 'staff' };
  }
}

class AccountsService extends CrudServiceBase<ScopedAccount> {
  constructor(entityManager: EntityManager) {
    super(entityManager, ScopedAccount);
  }
}

describe('CrudServiceBase.collectionScope', () => {
  it('bounds the collection by the scope, next to what the client filters', async () => {
    const { manager, findAndCount } = recordingManager();

    await new StaffAccountsService(manager).findAll({ queryParams: { filter: { name: 'Ana' } } });

    expect(findAndCount.mock.calls[0]?.[1].where).toEqual([{ name: 'Ana', kind: 'staff' }]);
  });

  it('bounds it when the client filters nothing', async () => {
    const { manager, findAndCount } = recordingManager();

    await new StaffAccountsService(manager).findAll();

    expect(findAndCount.mock.calls[0]?.[1].where).toEqual([{ kind: 'staff' }]);
  });

  // An id may address more than the collection lists; that rule lives where the id is resolved.
  it('does not scope a single-row read', async () => {
    const { manager, findOneOrFail } = recordingManager();

    await new StaffAccountsService(manager).findOne(ACCOUNT_ID);

    expect(findOneOrFail.mock.calls[0]?.[1].where).toEqual({ id: ACCOUNT_ID });
  });

  it('leaves the collection unscoped by default', async () => {
    const { manager, findAndCount } = recordingManager();

    await new AccountsService(manager).findAll({ queryParams: { filter: { name: 'Ana' } } });

    expect(findAndCount.mock.calls[0]?.[1].where).toEqual([{ name: 'Ana' }]);
  });
});
