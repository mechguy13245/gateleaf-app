import type { SqlClient, SqlRow } from "./postgres-store";

// Small adapters so the Postgres store works with each app's existing driver:
// postgres.js (VidLash, Siftwake), node-postgres (Gateleaf) and PGlite (tests).
// They are typed structurally, so this folder does not import any driver.

type Params = readonly unknown[];

/** postgres.js: `postgres(url)` or the `sql` handle inside `sql.begin`. */
export type PostgresJsLike = {
  unsafe(query: string, params?: never[]): PromiseLike<unknown>;
  begin?: unknown;
};

export function postgresJsClient(sql: PostgresJsLike): SqlClient {
  const client: SqlClient = {
    async query(text: string, params: Params = []) {
      return [...((await sql.unsafe(text, params as never[])) as SqlRow[])];
    },
    async transaction<T>(work: (tx: SqlClient) => Promise<T>) {
      if (typeof sql.begin !== "function") return work(client);
      const begin = sql.begin as (fn: (tx: PostgresJsLike) => Promise<T>) => Promise<T>;
      return begin.call(sql, (tx) => work(nested(tx)));
    },
  };
  return client;
}

function nested(sql: PostgresJsLike): SqlClient {
  // Already inside a transaction: run on the same connection.
  const client: SqlClient = {
    async query(text: string, params: Params = []) {
      return [...((await sql.unsafe(text, params as never[])) as SqlRow[])];
    },
    transaction: (work) => work(client),
  };
  return client;
}

type PgQueryable = {
  query(text: string, params?: unknown[]): Promise<{ rows: SqlRow[] }>;
};

/** node-postgres: a `Pool`. Transactions check out one client. */
export function nodePgClient(
  pool: PgQueryable & { connect(): Promise<PgQueryable & { release(): void }> },
): SqlClient {
  return {
    async query(text: string, params: Params = []) {
      return (await pool.query(text, [...params])).rows;
    },
    async transaction<T>(work: (tx: SqlClient) => Promise<T>) {
      const connection = await pool.connect();
      const tx: SqlClient = {
        async query(text: string, params: Params = []) {
          return (await connection.query(text, [...params])).rows;
        },
        transaction: (inner) => inner(tx),
      };
      try {
        await connection.query("BEGIN");
        const result = await work(tx);
        await connection.query("COMMIT");
        return result;
      } catch (error) {
        await connection.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}

type PgliteQueryable = {
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
};

/** PGlite: an in-process Postgres, used by tests. */
export function pgliteClient(
  db: PgliteQueryable & {
    transaction<T>(work: (tx: PgliteQueryable) => Promise<T>): Promise<T>;
  },
): SqlClient {
  const wrap = (handle: PgliteQueryable, inTransaction: boolean): SqlClient => {
    const client: SqlClient = {
      async query(text: string, params: Params = []) {
        return (await handle.query(text, [...params])).rows as SqlRow[];
      },
      transaction: (work) =>
        inTransaction ? work(client) : db.transaction((tx) => work(wrap(tx, true))),
    };
    return client;
  };
  return wrap(db, false);
}
