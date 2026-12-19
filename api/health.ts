import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSql } from './_lib/db';

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  try {
    const sql = getSql();
    const result = await sql`SELECT NOW() AS server_time`;
    return res.status(200).json({
      status: 'ok',
      database: 'neon-postgres',
      serverTime: result[0]?.['server_time'],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown database error';
    return res.status(500).json({ status: 'error', message });
  }
}
