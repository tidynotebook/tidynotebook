import type pg from 'pg';
import { openPool } from './pool.ts';

export async function withMigrationSession<T>(
  database: string | pg.PoolClient,
  run: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  if (typeof database !== 'string') return run(database);
  const pool = openPool({
    connectionString: database,
    poolName: 'migration',
    max: 1,
    connectionTimeoutMillis: 10_000,
    useQueryDeadlines: false,
  });
  try {
    const client = await pool.connect();
    try {
      return await run(client);
    } finally {
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}
