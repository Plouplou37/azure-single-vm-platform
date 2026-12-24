import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";

// What the API needs from the database. Every value goes through a "?" placeholder,
// never into the SQL text: no SQL injection. Tests pass a fake.
export interface Db {
  rows<T>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<number>; // number of rows changed
  // Several changes that must happen together or not at all
  tx<T>(work: (db: Db) => Promise<T>): Promise<T>;
}

function wrap(target: Pool | PoolConnection, tx: Db["tx"]): Db {
  return {
    async rows<T>(sql: string, params: unknown[] = []) {
      const [rows] = await target.execute<RowDataPacket[]>(sql, params as never);
      return rows as T[];
    },
    async run(sql: string, params: unknown[] = []) {
      const [result] = await target.execute<ResultSetHeader>(sql, params as never);
      return result.affectedRows;
    },
    tx,
  };
}

// The pool's connections, and each one's cache of prepared statements. Every distinct SQL text (a
// page number, a list's length, the day's date in currentAccess) is prepared once per connection
// and stays open on the server while it is in that cache. MySQL allows 16382 open at once for the
// whole server (max_prepared_stmt_count), past which every new query fails, for every user: 10
// connections x 500 stay far below. mysql2 closes a statement on the server when it drops it.
export const POOL = { connectionLimit: 10, maxPreparedStatements: 500 };

export function createDb(url: string): Db & { end(): Promise<void> } {
  const pool = mysql.createPool({
    uri: url,
    ...POOL,
    connectTimeout: 3000,
    timezone: "Z", // dates read and written in UTC; the screens convert to Paris time
  });

  const tx: Db["tx"] = async (work) => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const inner: Db = wrap(connection, (nested) => nested(inner)); // already inside: no new transaction
      const result = await work(inner);
      await connection.commit();
      return result;
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  };

  return { ...wrap(pool, tx), end: () => pool.end() };
}
