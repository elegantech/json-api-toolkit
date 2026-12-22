import type { HttpException } from '@nestjs/common';

import 'reflect-metadata';
import {
  Column,
  Entity,
  type EntityManager,
  EntityNotFoundError,
  type FindManyOptions,
  type FindOneOptions,
  type FindOptionsWhere,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { describe, expect, it, vi } from 'vitest';

// Through `#/` like the base itself, so both read the same decorator's metadata.
import { JsonApiResource } from '#/decorators/json-api-resource.decorator.js';

import { isEntityNotFoundError } from '../filters/json-api-entity-not-found-exception.filter.js';
import { CrudServiceBase } from './crud-service.base.js';

@Entity('scoped_accounts')
@JsonApiResource({ resourceType: 'scoped-accounts' })
class ScopedAccount {
  @PrimaryGeneratedColumn('uuid')
  id?: string;

  @Column('varchar')
  kind?: string;

  @Column('varchar')
  name?: string;

  @Column('uuid')
  ownerId?: string;
}

const ACCOUNT_ID = '0192f0c2-0000-7000-8000-000000000001';

/**
 * An `EntityManager` that finds nothing, writes nothing, and records the options each read receives. `softDelete` makes
 * the entity report a delete-date column, which `restore` and `withDeleted` require.
 */
const recordingManager = ({ softDelete = false } = {}) => {
  const findAndCount = vi.fn(
    async (_entity: unknown, _options: FindManyOptions): Promise<[ScopedAccount[], number]> => [[], 0]
  );

  const findOneOrFail = vi.fn(
    async (_entity: unknown, _options: FindOneOptions): Promise<ScopedAccount> => new ScopedAccount()
  );

  const findOneByOrFail = vi.fn(
    async (_entity: unknown, _where: FindOptionsWhere<ScopedAccount>): Promise<ScopedAccount> => new ScopedAccount()
  );

  const exists = vi.fn(async (_entity: unknown, _options: FindManyOptions): Promise<boolean> => true);

  const manager = {
    findAndCount,
    findOneOrFail,
    findOneByOrFail,
    exists,
    save: vi.fn(async (entity: ScopedAccount) => entity),
    remove: vi.fn(async (entity: ScopedAccount) => entity),
    recover: vi.fn(async (entity: ScopedAccount) => entity),
    // A transaction runs its callback against this same manager, so the reads inside it are recorded too.
    async transaction(run: (manager: EntityManager) => Promise<unknown>): Promise<unknown> {
      return run(this as unknown as EntityManager);
    },
    connection: { getMetadata: () => ({ deleteDateColumn: softDelete ? {} : undefined }) },
  } as unknown as EntityManager;

  return { manager, findAndCount, findOneOrFail, findOneByOrFail, exists };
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

// The rows the caller may reach, handed over per call, bound every operation that resolves rows.
describe('CrudServiceBase with a caller scope', () => {
  const reach = { ownerId: 'u-1' };

  it('bounds the collection by the caller scope, next to the service scope', async () => {
    const { manager, findAndCount } = recordingManager();

    await new StaffAccountsService(manager).findAll({ queryParams: { filter: { name: 'Ana' } }, scope: reach });

    expect(findAndCount.mock.calls[0]?.[1].where).toEqual([{ name: 'Ana', kind: 'staff', ownerId: 'u-1' }]);
  });

  it('ANDs each branch of a several-branch scope into the collection', async () => {
    const { manager, findAndCount } = recordingManager();

    await new AccountsService(manager).findAll({
      queryParams: { filter: { name: 'Ana' } },
      scope: [{ ownerId: 'u-1' }, { kind: 'public' }],
    });

    expect(findAndCount.mock.calls[0]?.[1].where).toEqual([
      { name: 'Ana', ownerId: 'u-1' },
      { name: 'Ana', kind: 'public' },
    ]);
  });

  // Unlike the service's own scope, the caller's bounds a fetch by id: a row out of reach is absent, not forbidden.
  it('resolves a single-row read within the caller scope', async () => {
    const { manager, findOneOrFail } = recordingManager();

    await new AccountsService(manager).findOne(ACCOUNT_ID, { scope: reach });

    expect(findOneOrFail.mock.calls[0]?.[1].where).toEqual({ id: ACCOUNT_ID, ownerId: 'u-1' });
  });

  it('updates only a row within the caller scope', async () => {
    const { manager, findOneByOrFail } = recordingManager();

    await new AccountsService(manager).update(
      ACCOUNT_ID,
      { data: { type: 'scoped-accounts', attributes: { name: 'Bo' } } },
      { scope: reach }
    );

    expect(findOneByOrFail.mock.calls[0]?.[1]).toEqual({ id: ACCOUNT_ID, ownerId: 'u-1' });
  });

  it('removes only a row within the caller scope', async () => {
    const { manager, findOneOrFail } = recordingManager();

    await new AccountsService(manager).remove(ACCOUNT_ID, { scope: reach });

    expect(findOneOrFail.mock.calls[0]?.[1].where).toEqual({ id: ACCOUNT_ID, ownerId: 'u-1' });
  });

  it('restores only a row within the caller scope', async () => {
    const { manager, findOneOrFail } = recordingManager({ softDelete: true });

    await new AccountsService(manager).restore(ACCOUNT_ID, { scope: reach });

    expect(findOneOrFail.mock.calls[0]?.[1]).toEqual({ where: { id: ACCOUNT_ID, ownerId: 'u-1' }, withDeleted: true });
  });

  it('refuses an empty scope before querying', async () => {
    const { manager, findAndCount } = recordingManager();

    await expect(new AccountsService(manager).findAll({ scope: [] })).rejects.toThrow(/empty scope/);

    expect(findAndCount).not.toHaveBeenCalled();
  });
});

describe('CrudServiceBase.create', () => {
  it('answers 403 to a body that names the id of the resource, before writing anything', async () => {
    const { manager } = recordingManager();

    const transaction = vi.spyOn(manager, 'transaction');

    const refusal = (await new AccountsService(manager)
      .create({ data: { type: 'scoped-accounts', id: ACCOUNT_ID, attributes: { name: 'Bo' } } })
      .catch((error: unknown) => error)) as HttpException;

    expect(refusal.getStatus()).toBe(403);

    expect(refusal.getResponse()).toMatchObject({
      errors: [{ status: '403', code: 'json-api/CLIENT_GENERATED_ID', source: { pointer: '/data/id' } }],
    });

    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('CrudServiceBase.update', () => {
  const OTHER_ACCOUNT_ID = '0192f0c2-0000-7000-8000-000000000002';

  it('answers 409 to a document that names another resource, before reading anything', async () => {
    const { manager, findOneByOrFail } = recordingManager();

    const refusal = (await new AccountsService(manager)
      .update(ACCOUNT_ID, { data: { type: 'scoped-accounts', id: OTHER_ACCOUNT_ID } })
      .catch((error: unknown) => error)) as HttpException;

    expect(refusal.getStatus()).toBe(409);

    expect(refusal.getResponse()).toMatchObject({
      errors: [{ status: '409', code: 'json-api/RESOURCE_ID_MISMATCH', source: { pointer: '/data/id' } }],
    });

    expect(findOneByOrFail).not.toHaveBeenCalled();
  });

  it('updates the resource the document names', async () => {
    const { manager, findOneByOrFail } = recordingManager();

    await new AccountsService(manager).update(ACCOUNT_ID, {
      data: { type: 'scoped-accounts', id: ACCOUNT_ID, attributes: { name: 'Bo' } },
    });

    expect(findOneByOrFail.mock.calls[0]?.[1]).toEqual({ id: ACCOUNT_ID });
  });
});

describe('CrudServiceBase.assertReachable', () => {
  it('asks whether a row within the scope exists, without loading it', async () => {
    const { manager, exists, findOneOrFail } = recordingManager();

    await new AccountsService(manager).assertReachable(ACCOUNT_ID, { scope: { ownerId: 'u-1' } });

    expect(exists).toHaveBeenCalledWith(ScopedAccount, { where: { id: ACCOUNT_ID, ownerId: 'u-1' } });

    expect(findOneOrFail).not.toHaveBeenCalled();
  });

  // The error a fetch raises, so the same filter answers 404 and the response does not say which of "exists" and
  // "within reach" failed.
  it('throws the not-found error a fetch would when no row is within reach', async () => {
    const { manager, exists } = recordingManager();

    exists.mockResolvedValueOnce(false);

    await expect(
      new AccountsService(manager).assertReachable(ACCOUNT_ID, { scope: { ownerId: 'u-1' } })
    ).rejects.toThrow(EntityNotFoundError);
  });

  it('reaches a soft-deleted row only when asked, and only where soft delete exists', async () => {
    const soft = recordingManager({ softDelete: true });

    await new AccountsService(soft.manager).assertReachable(ACCOUNT_ID, { withDeleted: true });

    expect(soft.exists.mock.calls[0]?.[1]).toEqual({ where: { id: ACCOUNT_ID }, withDeleted: true });

    const hard = recordingManager();

    await new AccountsService(hard.manager).assertReachable(ACCOUNT_ID, { withDeleted: true });

    expect(hard.exists.mock.calls[0]?.[1]).toEqual({ where: { id: ACCOUNT_ID } });
  });

  // Recognised by its shape, like the filter that answers it does: the rule that raises it is reached through `#/`, and
  // the test runner may load the `typeorm` of that copy apart from the one this file imports.
  it('refuses a malformed id as not found, before querying', async () => {
    const { manager, exists } = recordingManager();

    const refusal = await new AccountsService(manager).assertReachable('not-a-uuid').catch((error: unknown) => error);

    expect(isEntityNotFoundError(refusal)).toBe(true);

    expect(exists).not.toHaveBeenCalled();
  });
});
