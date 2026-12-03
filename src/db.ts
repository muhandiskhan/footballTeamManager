import dotenv from 'dotenv';
import { Pool } from 'pg';

dotenv.config({ path: ['.env.local', '.env'] });

declare global {
  var _neonPool: Pool | undefined;
}

export function getPool(): Pool {
  if (!globalThis._neonPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL environment variable is not set.');
    }
    globalThis._neonPool = new Pool({
      connectionString,
      max: 10,
      connectionTimeoutMillis: 15000,
    });
    globalThis._neonPool.on('error', (err) => {
      console.error('Unexpected Postgres pool error:', err);
    });
  }
  return globalThis._neonPool;
}

export async function query<T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const pool = getPool();
  const result = await pool.query<T>(text, params);
  return result.rows;
}
