import type pg from 'pg';
import { openPool, setQueryWorkload } from './pool.ts';

export async function withMigrationSession<T>(
  database: string | pg.PoolClient,
  run: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  if (typeof database !== 'string') return run(database);
  const pool = openPool({ connectionString: database, max: 1 });
  try {
    const client = await pool.connect();
    try {
      await setQueryWorkload(client, 'migrationMaintenance', false);
      return await run(client);
    } finally {
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}
