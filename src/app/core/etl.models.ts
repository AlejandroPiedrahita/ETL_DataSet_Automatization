export interface EtlJob {
  id: string;
  file_name: string;
  file_size_bytes: number;
  status: 'processing' | 'completed' | 'failed';
  total_rows: number;
  valid_rows: number;
  error_rows: number;
  duplicate_rows: number;
  quality_score: number | string;
  ai_summary: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface EtlAnomaly {
  id?: number;
  row_number: number;
  column_name: string;
  anomaly_type: string;
  severity: 'low' | 'medium' | 'high';
  raw_value: string | null;
  message: string;
}

export interface EtlRow {
  id: number;
  row_number: number;
  raw_data: Record<string, unknown>;
  cleaned_data: Record<string, unknown> | null;
  is_valid: boolean;
  is_duplicate: boolean;
}

export interface ColumnProfile {
  name: string;
  type: 'numeric' | 'text';
  nonNullCount: number;
  nullCount: number;
  uniqueCount: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  outliersCount: number;
  isPii: boolean;
}

export interface UploadResponse {
  job: EtlJob;
  anomalies: EtlAnomaly[];
  columnProfiles?: ColumnProfile[];
}

export interface JobDetailResponse {
  job: EtlJob;
  rows: EtlRow[];
  anomalies: EtlAnomaly[];
}
