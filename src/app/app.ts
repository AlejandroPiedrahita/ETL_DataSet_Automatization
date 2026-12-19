import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { EtlService } from './core/etl.service';
import type { ColumnProfile, EtlAnomaly, EtlJob, EtlRow } from './core/etl.models';

@Component({
  selector: 'app-root',
  imports: [CommonModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  private readonly etlService = inject(EtlService);

  readonly isLoading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly cleaningReport = signal<string | null>(null);
  readonly dbStatus = signal<'checking' | 'connected' | 'offline'>('checking');

  readonly jobs = signal<EtlJob[]>([]);
  readonly activeJob = signal<EtlJob | null>(null);
  readonly anomalies = signal<EtlAnomaly[]>([]);
  readonly rows = signal<EtlRow[]>([]);
  readonly columnProfiles = signal<ColumnProfile[]>([]);

  readonly qualityChart = computed(() => {
    const job = this.activeJob();
    if (!job || job.total_rows === 0) {
      return { validPct: 0, errorPct: 0, dupPct: 0, score: 0, validDash: '0 251.2', errorDash: '0 251.2', errorOffset: 0, dupDash: '0 251.2', dupOffset: 0 };
    }
    const total = job.total_rows;
    const valid = job.valid_rows;
    const dup = job.duplicate_rows;
    const err = Math.max(0, job.error_rows - dup);
    const circ = 251.2; // 2 * PI * 40
    const validLen = (valid / total) * circ;
    const errLen = (err / total) * circ;
    const dupLen = (dup / total) * circ;

    return {
      validPct: Math.round((valid / total) * 100),
      errorPct: Math.round((err / total) * 100),
      dupPct: Math.round((dup / total) * 100),
      score: Number(job.quality_score),
      validDash: `${validLen.toFixed(1)} ${circ}`,
      errorDash: `${errLen.toFixed(1)} ${circ}`,
      errorOffset: -validLen,
      dupDash: `${dupLen.toFixed(1)} ${circ}`,
      dupOffset: -(validLen + errLen),
    };
  });

  readonly anomalyBreakdown = computed(() => {
    const list = this.anomalies();
    const counts = new Map<string, { type: string; count: number; severity: string }>();
    for (const a of list) {
      const existing = counts.get(a.anomaly_type);
      if (existing) {
        existing.count++;
      } else {
        counts.set(a.anomaly_type, { type: a.anomaly_type, count: 1, severity: a.severity });
      }
    }
    const items = Array.from(counts.values()).sort((a, b) => b.count - a.count);
    const max = items.length > 0 ? items[0].count : 1;
    return items.map((item) => ({
      ...item,
      pct: Math.round((item.count / max) * 100),
    }));
  });

  readonly historyTrend = computed(() => {
    return [...this.jobs()]
      .slice(0, 8)
      .reverse()
      .map((j) => ({
        id: j.id,
        label: j.file_name.length > 14 ? j.file_name.slice(0, 12) + '…' : j.file_name,
        score: Number(j.quality_score),
      }));
  });

  readonly columnHeatmap = computed(() => {
    const list = this.anomalies();
    const map = new Map<string, { column: string; count: number; high: number; medium: number; low: number }>();
    for (const a of list) {
      const col = a.column_name === '_row' ? 'Fila completa (Duplicados)' : a.column_name;
      const entry = map.get(col) ?? { column: col, count: 0, high: 0, medium: 0, low: 0 };
      entry.count++;
      if (a.severity === 'high') entry.high++;
      else if (a.severity === 'medium') entry.medium++;
      else entry.low++;
      map.set(col, entry);
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .map((item) => ({
        ...item,
        heat: item.high > 0 ? 'heat-high' : item.medium > 0 ? 'heat-medium' : 'heat-low',
      }));
  });

  readonly usabilityVerdict = computed(() => {
    const job = this.activeJob();
    if (!job) return null;
    const score = Number(job.quality_score);
    const highCount = this.anomalies().filter((a) => a.severity === 'high').length;

    if (score >= 90 && highCount === 0) {
      return {
        level: 'usable',
        title: 'ARCHIVO USABLE PARA PRODUCCIÓN',
        reason: `Calidad del ${score}% sin errores críticos. Listo para ingesta directa o exportación.`,
      };
    }
    if (score >= 70) {
      return {
        level: 'partial',
        title: 'USABLE CON LIMPIEZA PREVIA',
        reason: `Calidad del ${score}% (${highCount} errores críticos). Usa "Exportar Filas Limpias" para descartar registros inválidos.`,
      };
    }
    return {
      level: 'blocked',
      title: 'NO USABLE — REQUIERE CORRECCIÓN EN ORIGEN',
      reason: `Calidad del ${score}% (${highCount} errores críticos). Revisa el mapa de calor y corrige el archivo fuente.`,
    };
  });

  ngOnInit(): void {
    this.checkHealth();
    this.loadJobs();
  }

  checkHealth(): void {
    this.etlService.getHealth().subscribe({
      next: () => this.dbStatus.set('connected'),
      error: () => this.dbStatus.set('offline'),
    });
  }

  loadJobs(): void {
    this.etlService.getJobs().subscribe({
      next: (res) => {
        this.jobs.set(res.jobs);
        if (!this.activeJob() && res.jobs.length > 0) {
          this.selectJob(res.jobs[0].id);
        }
      },
      error: () => {
        // Silent on initial load if API is not running locally
      },
    });
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.errorMessage.set(null);
    this.isLoading.set(true);

    try {
      const parsedRows = await this.etlService.parseSpreadsheet(file);
      if (parsedRows.length === 0) {
        this.errorMessage.set('El archivo está vacío o no tiene filas válidas.');
        this.isLoading.set(false);
        return;
      }

      this.etlService.uploadDataset(file.name, file.size, parsedRows).subscribe({
        next: (res) => {
          this.activeJob.set(res.job);
          this.anomalies.set(res.anomalies);
          this.columnProfiles.set(res.columnProfiles ?? []);
          this.rows.set(
            parsedRows.map((raw, idx) => ({
              id: idx + 1,
              row_number: idx + 1,
              raw_data: raw,
              cleaned_data: raw,
              is_valid: true,
              is_duplicate: false,
            }))
          );
          this.jobs.update((prev) => [res.job, ...prev]);
          this.selectJob(res.job.id);
          this.isLoading.set(false);
        },
        error: (err) => {
          this.errorMessage.set(err?.error?.error || 'Error al procesar el archivo en el servidor.');
          this.isLoading.set(false);
        },
      });
    } catch {
      this.errorMessage.set('No se pudo leer el archivo Excel/CSV.');
      this.isLoading.set(false);
    } finally {
      input.value = '';
    }
  }

  readonly demoDatasets: Array<{ id: string; label: string; fileName: string; rows: Record<string, unknown>[] }> = [
    {
      id: 'ventas_errores',
      label: 'Ventas Q4 (100 filas · Errores y duplicados)',
      fileName: 'demo_ventas_q4_100.xlsx',
      rows: Array.from({ length: 100 }, (_, i) => {
        const n = i + 1;
        if (n % 10 === 0) {
          return { id: 'ORD-DUP-01', customer: 'Ana Torres', email: 'ana.torres@empresa.com', amount: 1250.5, country: 'CO' };
        }
        if (n % 11 === 0) {
          return { id: `ORD-${1000 + n}`, customer: `Cliente ${n}`, email: `cliente_${n}_invalido`, amount: 890, country: 'MX' };
        }
        if (n % 13 === 0) {
          return { id: `ORD-${1000 + n}`, customer: `Cliente ${n}`, email: `cliente${n}@correo.co`, amount: 'N/A', country: 'CO' };
        }
        if (n % 17 === 0) {
          return { id: `ORD-${1000 + n}`, customer: '', email: `cliente${n}@test.com`, amount: 450.25, country: 'PE' };
        }
        return {
          id: `ORD-${1000 + n}`,
          customer: `Cliente ${n}`,
          email: `cliente${n}@empresa.com`,
          amount: Number((500 + (n * 37) % 2500).toFixed(2)),
          country: ['CO', 'MX', 'PE', 'CL'][n % 4],
        };
      }),
    },
    {
      id: 'clientes_limpio',
      label: 'Clientes Banca (100 filas · 100% Limpio)',
      fileName: 'clientes_banca_100_limpio.xlsx',
      rows: Array.from({ length: 100 }, (_, i) => {
        const n = i + 1;
        return {
          id: `CLI-${String(n).padStart(3, '0')}`,
          customer: `Titular Banca ${n}`,
          email: `titular${n}@banco.co`,
          amount: 2500 + n * 45,
          country: ['CO', 'MX', 'PE', 'CL'][n % 4],
        };
      }),
    },
    {
      id: 'transacciones_outliers',
      label: 'Transacciones (100 filas · Outliers IQR)',
      fileName: 'transacciones_100_outliers.xlsx',
      rows: Array.from({ length: 100 }, (_, i) => {
        const n = i + 1;
        const isOutlier = n === 15 || n === 33 || n === 52 || n === 71 || n === 88 || n === 99;
        return {
          id: `TX-${String(n).padStart(3, '0')}`,
          customer: `Comercio ${n}`,
          email: `comercio${n}@shop.com`,
          amount: isOutlier ? 45000 + n * 500 : 100 + (n % 15) * 10,
          country: ['CO', 'MX', 'PE'][n % 3],
        };
      }),
    },
    {
      id: 'empleados_pii',
      label: 'Nómina / Empleados (100 filas · PII y Nulos)',
      fileName: 'nomina_empleados_100_pii.xlsx',
      rows: Array.from({ length: 100 }, (_, i) => {
        const n = i + 1;
        return {
          nombre: `empleado numero ${n}`,
          cedula: n % 12 === 0 ? '' : `${10200000 + n}`,
          telefono: n % 15 === 0 ? '' : `300${String(1000000 + n).slice(0, 7)}`,
          email: n % 14 === 0 ? `emp_${n}_sin_arroba` : `empleado${n}@corp.com`,
          total: n % 18 === 0 ? 'pendiente' : 2200 + n * 20,
        };
      }),
    },
  ];

  onDemoSelected(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const datasetId = select.value;
    if (!datasetId) return;

    const dataset = this.demoDatasets.find((d) => d.id === datasetId);
    select.value = '';
    if (!dataset) return;

    this.errorMessage.set(null);
    this.isLoading.set(true);

    this.etlService.uploadDataset(dataset.fileName, dataset.rows.length * 120, dataset.rows).subscribe({
      next: (res) => {
        this.activeJob.set(res.job);
        this.anomalies.set(res.anomalies);
        this.columnProfiles.set(res.columnProfiles ?? []);
        this.rows.set(
          dataset.rows.map((raw, idx) => ({
            id: idx + 1,
            row_number: idx + 1,
            raw_data: raw,
            cleaned_data: raw,
            is_valid: true,
            is_duplicate: false,
          }))
        );
        this.jobs.update((prev) => [res.job, ...prev]);
        this.selectJob(res.job.id);
        this.isLoading.set(false);
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.error || 'Error al cargar el dataset de demostración.');
        this.isLoading.set(false);
      },
    });
  }

  selectJob(id: string): void {
    this.etlService.getJobDetail(id).subscribe({
      next: (res) => {
        this.activeJob.set(res.job);
        this.anomalies.set(res.anomalies);
        this.rows.set(res.rows);
      },
    });
  }

  exportCleaned(): void {
    const job = this.activeJob();
    if (!job) return;
    const validCleaned = this.rows()
      .filter((r) => r.is_valid && r.cleaned_data)
      .map((r) => r.cleaned_data as Record<string, unknown>);

    if (validCleaned.length === 0) {
      this.errorMessage.set('No hay filas válidas para exportar en este lote.');
      return;
    }

    this.etlService.exportCleanedRows(job.file_name, validCleaned);
  }

  cleanAndDownloadColab(): void {
    const job = this.activeJob();
    if (!job || this.rows().length === 0) return;

    const rawRows = this.rows().map((r) => r.raw_data);
    const stats = this.etlService.cleanAndExportColabStyle(job.file_name, rawRows);
    this.cleaningReport.set(
      `Limpieza Colab aplicada: ${stats.exportedRows} filas exportadas · ${stats.removedMissingKeys} filas eliminadas sin clave única (id/cédula) · ${stats.removedDuplicates} duplicados eliminados · ${stats.imputedNulls} nulos imputados · ${stats.cappedOutliers} outliers IQR ajustados.`
    );
  }
}
