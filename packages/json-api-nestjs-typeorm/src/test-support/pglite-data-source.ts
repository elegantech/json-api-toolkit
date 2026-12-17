import { PGlite } from '@electric-sql/pglite';
import { Duplex } from 'node:stream';
import { DataSource } from 'typeorm';

import type { ClassType } from '@elegantech/json-api-core';

/**
 * What the `pg` driver writes to and reads from in place of a socket: each message goes to a PostgreSQL running inside
 * this process, and its answer comes back on the same stream.
 *
 * Driving PGlite through `pg`, and not through its own API, keeps what an application sees: the same driver, the same
 * JavaScript type for each column and the same error members.
 */
class PgliteStream extends Duplex {
  constructor(private readonly database: PGlite) {
    super();
  }

  // The part of `net.Socket` that `pg` calls.

  connect(): this {
    queueMicrotask(() => this.emit('connect'));

    return this;
  }

  setNoDelay(): this {
    return this;
  }

  setKeepAlive(): this {
    return this;
  }

  ref(): this {
    return this;
  }

  unref(): this {
    return this;
  }

  override _read(): void {
    // Answers are pushed as they arrive.
  }

  override _write(message: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    this.database.execProtocolRaw(message).then((answer) => {
      if (answer.length > 0) {
        this.push(Buffer.from(answer));
      }

      callback();
    }, callback);
  }

  override _final(callback: (error?: Error | null) => void): void {
    this.push(null);

    callback();
  }
}

export interface ITestDatabase {
  dataSource: DataSource;

  /**
   * Empties every table and restarts its sequences, so the ids of each test start at 1.
   */
  clear(): Promise<void>;

  close(): Promise<void>;
}

/**
 * Starts an in-memory PostgreSQL with the tables of `entities`. It needs no server, container or port.
 */
export const createTestDatabase = async (entities: ClassType<object>[]): Promise<ITestDatabase> => {
  const database = await PGlite.create();

  const dataSource = new DataSource({
    type: 'postgres',
    entities,
    synchronize: true,
    // `gen_random_uuid()` is built into PostgreSQL; the default, `uuid-ossp`, is an extension PGlite does not load.
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    username: 'postgres',
    database: 'postgres',
    // PGlite serves a single session.
    poolSize: 1,
    extra: { stream: () => new PgliteStream(database) },
  });

  await dataSource.initialize();

  const tables = dataSource.entityMetadatas.map(({ tableName }) => `"${tableName}"`).join(', ');

  return {
    dataSource,
    clear: async () => {
      await dataSource.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
    },
    close: async () => {
      await dataSource.destroy();

      await database.close();
    },
  };
};
