import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSql } from '../../_lib/db';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const id = req.query['id'];
  if (typeof id !== 'string' || !id) {
    return res.status(400).json({ error: 'Missing job id' });
  }

  try {
    const sql = getSql();
    const jobs = await sql`SELECT * FROM etl_jobs WHERE id = ${id} LIMIT 1`;
    if (jobs.length === 0) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const rows = await sql`
      SELECT id, row_number, raw_data, cleaned_data, is_valid, is_duplicate
      FROM etl_rows
      WHERE job_id = ${id}
      ORDER BY row_number ASC
      LIMIT 200
    `;

    const anomalies = await sql`
      SELECT id, row_number, column_name, anomaly_type, severity, raw_value, message
      FROM etl_anomalies
      WHERE job_id = ${id}
      ORDER BY row_number ASC
      LIMIT 200
    `;

    return res.status(200).json({
      job: jobs[0],
      rows,
      anomalies,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch job details';
    return res.status(500).json({ error: message });
  }
}
