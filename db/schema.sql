CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Registro de cada ejecución ETL
CREATE TABLE IF NOT EXISTS etl_jobs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name       TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('processing', 'completed', 'failed')),
    total_rows      INTEGER NOT NULL DEFAULT 0,
    valid_rows      INTEGER NOT NULL DEFAULT 0,
    error_rows      INTEGER NOT NULL DEFAULT 0,
    duplicate_rows  INTEGER NOT NULL DEFAULT 0,
    quality_score   NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    ai_summary      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at    TIMESTAMPTZ
);

-- 2. Filas procesadas (normalizadas + estado de validación)
CREATE TABLE IF NOT EXISTS etl_rows (
    id              BIGSERIAL PRIMARY KEY,
    job_id          UUID NOT NULL REFERENCES etl_jobs(id) ON DELETE CASCADE,
    row_number      INTEGER NOT NULL,
    raw_data        JSONB NOT NULL,
    cleaned_data    JSONB,
    is_valid        BOOLEAN NOT NULL DEFAULT TRUE,
    is_duplicate    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Anomalías detectadas por fila/columna
CREATE TABLE IF NOT EXISTS etl_anomalies (
    id              BIGSERIAL PRIMARY KEY,
    job_id          UUID NOT NULL REFERENCES etl_jobs(id) ON DELETE CASCADE,
    row_number      INTEGER NOT NULL,
    column_name     TEXT NOT NULL,
    anomaly_type    TEXT NOT NULL,
    severity        TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
    raw_value       TEXT,
    message         TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_etl_rows_job_id ON etl_rows(job_id);
CREATE INDEX IF NOT EXISTS idx_etl_anomalies_job_id ON etl_anomalies(job_id);
CREATE INDEX IF NOT EXISTS idx_etl_jobs_created_at ON etl_jobs(created_at DESC);
