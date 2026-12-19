import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSql } from '../_lib/db';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const sql = getSql();
    const jobs = await sql`
      SELECT id, file_name, file_size_bytes, status, total_rows, valid_rows, error_rows, duplicate_rows, quality_score, ai_summary, created_at, completed_at
      FROM etl_jobs
      ORDER BY created_at DESC
      LIMIT 25
    `;
    return res.status(200).json({ jobs });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch ETL jobs';
    return res.status(500).json({ error: message });
  }
}
