export interface EtlAnomalyInput {
  row_number: number;
  column_name: string;
  anomaly_type: string;
  severity: 'low' | 'medium' | 'high';
  raw_value: string | null;
  message: string;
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

export interface ValidatedRow {
  row_number: number;
  raw_data: Record<string, unknown>;
  cleaned_data: Record<string, unknown>;
  is_valid: boolean;
  is_duplicate: boolean;
}

export interface ValidationResult {
  totalRows: number;
  validRows: number;
  errorRows: number;
  duplicateRows: number;
  qualityScore: number;
  rows: ValidatedRow[];
  anomalies: EtlAnomalyInput[];
  columnProfiles: ColumnProfile[];
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PII_KEYWORDS = ['email', 'correo', 'telefono', 'phone', 'cedula', 'dni', 'direccion', 'address'];

function toTitleCase(value: string): string {
  return value.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase());
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function validateDataset(rawRows: Record<string, unknown>[]): ValidationResult {
  const seenKeys = new Set<string>();
  const rows: ValidatedRow[] = [];
  const anomalies: EtlAnomalyInput[] = [];

  const columnValues = new Map<string, string[]>();
  const numericValues = new Map<string, Array<{ rowNumber: number; value: number; raw: string }>>();

  let validRows = 0;
  let errorRows = 0;
  let duplicateRows = 0;

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const cleaned: Record<string, unknown> = {};
    let rowHasError = false;

    for (const [key, val] of Object.entries(raw)) {
      const normalizedKey = key.trim();
      const strVal = val === null || val === undefined ? '' : String(val).trim();

      if (!columnValues.has(normalizedKey)) {
        columnValues.set(normalizedKey, []);
        numericValues.set(normalizedKey, []);
      }
      columnValues.get(normalizedKey)!.push(strVal);

      if (strVal === '') {
        cleaned[normalizedKey] = null;
        rowHasError = true;
        anomalies.push({
          row_number: rowNumber,
          column_name: normalizedKey,
          anomaly_type: 'missing_value',
          severity: 'medium',
          raw_value: null,
          message: `Missing or empty value in column "${normalizedKey}".`,
        });
        continue;
      }

      const lowerKey = normalizedKey.toLowerCase();
      cleaned[normalizedKey] =
        lowerKey.includes('name') || lowerKey.includes('nombre') || lowerKey.includes('customer')
          ? toTitleCase(strVal)
          : strVal;

      const numericCandidate = Number(strVal.replace(/,/g, ''));
      if (!Number.isNaN(numericCandidate) && strVal !== '') {
        numericValues.get(normalizedKey)!.push({ rowNumber, value: numericCandidate, raw: strVal });
      }

      if (lowerKey.includes('email') && !EMAIL_REGEX.test(strVal)) {
        rowHasError = true;
        anomalies.push({
          row_number: rowNumber,
          column_name: normalizedKey,
          anomaly_type: 'invalid_email',
          severity: 'high',
          raw_value: strVal,
          message: `Invalid email format "${strVal}" in column "${normalizedKey}".`,
        });
      }

      if (
        (lowerKey.includes('amount') || lowerKey.includes('price') || lowerKey.includes('total')) &&
        Number.isNaN(numericCandidate)
      ) {
        rowHasError = true;
        anomalies.push({
          row_number: rowNumber,
          column_name: normalizedKey,
          anomaly_type: 'invalid_number',
          severity: 'high',
          raw_value: strVal,
          message: `Expected numeric value in "${normalizedKey}", got "${strVal}".`,
        });
      }
    }

    const rowSignature = JSON.stringify(cleaned);
    const isDuplicate = seenKeys.has(rowSignature);
    if (isDuplicate) {
      duplicateRows++;
      anomalies.push({
        row_number: rowNumber,
        column_name: '_row',
        anomaly_type: 'duplicate_row',
        severity: 'low',
        raw_value: null,
        message: `Row ${rowNumber} is an exact duplicate of a previous row.`,
      });
    } else {
      seenKeys.add(rowSignature);
    }

    const isValid = !rowHasError && !isDuplicate;
    if (isValid) {
      validRows++;
    } else {
      errorRows++;
    }

    rows.push({
      row_number: rowNumber,
      raw_data: raw,
      cleaned_data: cleaned,
      is_valid: isValid,
      is_duplicate: isDuplicate,
    });
  });

  // IQR Outlier detection & Column Profiling (inspired by Sesion 2 & Proyecto Final)
  const columnProfiles: ColumnProfile[] = [];
  for (const [colName, vals] of columnValues.entries()) {
    const nonNull = vals.filter((v) => v !== '');
    const nums = numericValues.get(colName) ?? [];
    const isNumeric = nonNull.length > 0 && nums.length >= Math.ceil(nonNull.length * 0.8);
    let min: number | null = null;
    let max: number | null = null;
    let mean: number | null = null;
    let outliersCount = 0;

    if (isNumeric && nums.length > 0) {
      const sorted = nums.map((n) => n.value).sort((a, b) => a - b);
      min = Number(sorted[0].toFixed(2));
      max = Number(sorted[sorted.length - 1].toFixed(2));
      mean = Number((sorted.reduce((acc, v) => acc + v, 0) / sorted.length).toFixed(2));

      if (sorted.length >= 4) {
        const q1 = quantile(sorted, 0.25);
        const q3 = quantile(sorted, 0.75);
        const iqr = q3 - q1;
        const lower = q1 - 1.5 * iqr;
        const upper = q3 + 1.5 * iqr;

        for (const item of nums) {
          if (item.value < lower || item.value > upper) {
            outliersCount++;
            anomalies.push({
              row_number: item.rowNumber,
              column_name: colName,
              anomaly_type: 'outlier_iqr',
              severity: 'medium',
              raw_value: item.raw,
              message: `Outlier IQR detected in "${colName}" (${item.value} outside [${lower.toFixed(2)}, ${upper.toFixed(2)}]).`,
            });
          }
        }
      }
    }

    const lowerCol = colName.toLowerCase();
    columnProfiles.push({
      name: colName,
      type: isNumeric ? 'numeric' : 'text',
      nonNullCount: nonNull.length,
      nullCount: vals.length - nonNull.length,
      uniqueCount: new Set(nonNull).size,
      min,
      max,
      mean,
      outliersCount,
      isPii: PII_KEYWORDS.some((kw) => lowerCol.includes(kw)),
    });
  }

  const totalRows = rawRows.length;
  const qualityScore = totalRows > 0 ? Number(((validRows / totalRows) * 100).toFixed(2)) : 0;

  return {
    totalRows,
    validRows,
    errorRows,
    duplicateRows,
    qualityScore,
    rows,
    anomalies,
    columnProfiles,
  };
}
