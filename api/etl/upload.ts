import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSql } from '../_lib/db';
import { validateDataset } from '../_lib/validator';
import { generateAnomalySummary } from '../_lib/ai';

interface UploadBody {
  fileName?: string;
  fileSizeBytes?: number;
  rows?: Record<string, unknown>[];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = (req.body ?? {}) as UploadBody;
    const fileName = body.fileName?.trim() || 'dataset.xlsx';
    const fileSizeBytes = Number(body.fileSizeBytes ?? 0);
    const rawRows = Array.isArray(body.rows) ? body.rows : [];

    if (rawRows.length === 0) {
      return res.status(400).json({ error: 'Dataset must contain at least one row.' });
    }

    const validation = validateDataset(rawRows);
    const aiSummary = await generateAnomalySummary(
      fileName,
      validation.totalRows,
      validation.validRows,
      validation.errorRows,
      validation.duplicateRows,
      validation.qualityScore,
      validation.anomalies
    );

    const sql = getSql();
    const jobRows = await sql`
      INSERT INTO etl_jobs (
        file_name,
        file_size_bytes,
        status,
        total_rows,
        valid_rows,
        error_rows,
        duplicate_rows,
        quality_score,
        ai_summary,
        completed_at
      )
      VALUES (
        ${fileName},
        ${fileSizeBytes},
        'completed',
        ${validation.totalRows},
        ${validation.validRows},
        ${validation.errorRows},
        ${validation.duplicateRows},
        ${validation.qualityScore},
        ${aiSummary},
        NOW()
      )
      RETURNING *
    `;

    const job = jobRows[0];
    const jobId = job['id'] as string;

    for (const row of validation.rows.slice(0, 200)) {
      await sql`
        INSERT INTO etl_rows (job_id, row_number, raw_data, cleaned_data, is_valid, is_duplicate)
        VALUES (
          ${jobId},
          ${row.row_number},
          ${JSON.stringify(row.raw_data)}::jsonb,
          ${JSON.stringify(row.cleaned_data)}::jsonb,
          ${row.is_valid},
          ${row.is_duplicate}
        )
      `;
    }

    for (const anomaly of validation.anomalies.slice(0, 200)) {
      await sql`
        INSERT INTO etl_anomalies (job_id, row_number, column_name, anomaly_type, severity, raw_value, message)
        VALUES (
          ${jobId},
          ${anomaly.row_number},
          ${anomaly.column_name},
          ${anomaly.anomaly_type},
          ${anomaly.severity},
          ${anomaly.raw_value},
          ${anomaly.message}
        )
      `;
    }

    return res.status(201).json({
      job,
      anomalies: validation.anomalies,
      columnProfiles: validation.columnProfiles,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to process ETL upload';
    return res.status(500).json({ error: message });
  }
}
