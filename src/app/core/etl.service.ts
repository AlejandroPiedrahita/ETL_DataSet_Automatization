import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import * as XLSX from 'xlsx';
import type { EtlJob, JobDetailResponse, UploadResponse } from './etl.models';

@Injectable({ providedIn: 'root' })
export class EtlService {
  private readonly http = inject(HttpClient);

  getHealth(): Observable<{ status: string; database: string; serverTime: string }> {
    return this.http.get<{ status: string; database: string; serverTime: string }>('/api/health');
  }

  getJobs(): Observable<{ jobs: EtlJob[] }> {
    return this.http.get<{ jobs: EtlJob[] }>('/api/etl/jobs');
  }

  getJobDetail(id: string): Observable<JobDetailResponse> {
    return this.http.get<JobDetailResponse>(`/api/etl/jobs/${id}`);
  }

  uploadDataset(
    fileName: string,
    fileSizeBytes: number,
    rows: Record<string, unknown>[]
  ): Observable<UploadResponse> {
    return this.http.post<UploadResponse>('/api/etl/upload', {
      fileName,
      fileSizeBytes,
      rows,
    });
  }

  async parseSpreadsheet(file: File): Promise<Record<string, unknown>[]> {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return [];
    }
    const sheet = workbook.Sheets[firstSheetName];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  }

  exportCleanedRows(fileName: string, rows: Record<string, unknown>[]): void {
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'CleanedData');
    const outName = fileName.replace(/\.(xlsx|xls|csv)$/i, '') + '_cleaned.xlsx';
    XLSX.writeFile(workbook, outName);
  }

  cleanAndExportColabStyle(
    fileName: string,
    rawRows: Record<string, unknown>[]
  ): {
    removedDuplicates: number;
    removedMissingKeys: number;
    imputedNulls: number;
    cappedOutliers: number;
    exportedRows: number;
  } {
    const UNIQUE_KEY_NAMES = [
      'id', 'cedula', 'cédula', 'dni', 'nit', 'rut', 'rfc', 'curp', 'pasaporte', 'passport', 'ssn',
      'documento', 'doc_id', 'num_doc', 'identificacion',
      'factura', 'invoice', 'orden', 'order_id', 'pedido', 'transaccion', 'transaction_id', 'tx_id',
      'referencia', 'reference', 'recibo', 'ticket', 'folio', 'comprobante',
      'sku', 'codigo', 'code', 'barcode', 'ean', 'upc', 'guia', 'tracking', 'serial', 'placa', 'vin',
      'contrato', 'contract_id', 'cuenta', 'account_id', 'poliza', 'matricula', 'legajo',
      'empleado_id', 'cliente_id', 'customer_id', 'usuario_id', 'user_id',
    ];
    const seenRowSigs = new Set<string>();
    const seenUniqueKeys = new Set<string>();
    const deduped: Record<string, unknown>[] = [];
    let removedDuplicates = 0;
    let removedMissingKeys = 0;

    for (const row of rawRows) {
      const normalized: Record<string, unknown> = {};
      let missingCriticalKey = false;
      let uniqueKeyValue: string | null = null;

      for (const [k, v] of Object.entries(row)) {
        const key = k.trim();
        const str = v === null || v === undefined ? '' : String(v).trim();
        const lower = key.toLowerCase();

        if (UNIQUE_KEY_NAMES.some((uk) => lower === uk || lower.includes(uk))) {
          if (str === '') {
            missingCriticalKey = true;
          } else if (uniqueKeyValue === null) {
            uniqueKeyValue = `${lower}:${str}`;
          }
        }

        normalized[key] =
          str !== '' && (lower.includes('name') || lower.includes('nombre') || lower.includes('customer'))
            ? str.replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
            : str;
      }

      if (missingCriticalKey) {
        removedMissingKeys++;
        continue;
      }

      const sig = JSON.stringify(normalized);
      if (seenRowSigs.has(sig) || (uniqueKeyValue && seenUniqueKeys.has(uniqueKeyValue))) {
        removedDuplicates++;
      } else {
        seenRowSigs.add(sig);
        if (uniqueKeyValue) seenUniqueKeys.add(uniqueKeyValue);
        deduped.push(normalized);
      }
    }

    const columns = deduped.length > 0 ? Object.keys(deduped[0]) : [];
    const numericBounds = new Map<string, { median: number; lower: number; upper: number }>();

    for (const col of columns) {
      const nums = deduped
        .map((r) => Number(String(r[col] ?? '').replace(/,/g, '')))
        .filter((n) => !Number.isNaN(n) && String(deduped[0][col] ?? '') !== '');

      if (nums.length >= Math.max(4, Math.ceil(deduped.length * 0.6))) {
        const sorted = [...nums].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        const q1 = sorted[Math.floor((sorted.length - 1) * 0.25)];
        const q3 = sorted[Math.floor((sorted.length - 1) * 0.75)];
        const iqr = q3 - q1;
        numericBounds.set(col, {
          median: Number(median.toFixed(2)),
          lower: q1 - 1.5 * iqr,
          upper: q3 + 1.5 * iqr,
        });
      }
    }

    let imputedNulls = 0;
    let cappedOutliers = 0;

    const cleanedRows = deduped.map((row) => {
      const out: Record<string, unknown> = {};
      for (const col of columns) {
        const rawVal = String(row[col] ?? '').trim();
        const bounds = numericBounds.get(col);
        if (bounds) {
          const num = Number(rawVal.replace(/,/g, ''));
          if (rawVal === '' || Number.isNaN(num)) {
            out[col] = bounds.median;
            imputedNulls++;
          } else if (num < bounds.lower) {
            out[col] = Number(bounds.lower.toFixed(2));
            cappedOutliers++;
          } else if (num > bounds.upper) {
            out[col] = Number(bounds.upper.toFixed(2));
            cappedOutliers++;
          } else {
            out[col] = num;
          }
        } else {
          if (rawVal === '') {
            out[col] = 'Sin Datos';
            imputedNulls++;
          } else {
            out[col] = rawVal;
          }
        }
      }
      return out;
    });

    this.exportCleanedRows(fileName.replace(/\.(xlsx|xls|csv)$/i, '') + '_colab', cleanedRows);

    return {
      removedDuplicates,
      removedMissingKeys,
      imputedNulls,
      cappedOutliers,
      exportedRows: cleanedRows.length,
    };
  }
}
