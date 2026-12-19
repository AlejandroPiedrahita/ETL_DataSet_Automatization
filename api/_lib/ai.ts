import type { EtlAnomalyInput } from './validator';

export async function generateAnomalySummary(
  fileName: string,
  totalRows: number,
  validRows: number,
  errorRows: number,
  duplicateRows: number,
  qualityScore: number,
  anomalies: EtlAnomalyInput[]
): Promise<string> {
  const fallback = buildDeterministicSummary(
    fileName,
    totalRows,
    validRows,
    errorRows,
    duplicateRows,
    qualityScore,
    anomalies
  );

  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    return fallback;
  }

  try {
    const sample = anomalies.slice(0, 15).map((a) => `Row ${a.row_number} [${a.severity}] ${a.column_name}: ${a.message}`);
    const prompt = [
      `Summarize the data quality results for "${fileName}" in 3 concise bullet points (Spanish or English matching data):`,
      `Total rows: ${totalRows}, Valid: ${validRows}, Errors: ${errorRows}, Duplicates: ${duplicateRows}, Quality Score: ${qualityScore}%.`,
      sample.length > 0 ? `Sample anomalies:\n${sample.join('\n')}` : 'No anomalies detected.',
    ].join('\n');

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );

    if (!response.ok) {
      return fallback;
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || fallback;
  } catch {
    return fallback;
  }
}

function buildDeterministicSummary(
  fileName: string,
  totalRows: number,
  validRows: number,
  errorRows: number,
  duplicateRows: number,
  qualityScore: number,
  anomalies: EtlAnomalyInput[]
): string {
  if (anomalies.length === 0) {
    return `Archivo "${fileName}" procesado con ${totalRows} filas. Calidad del 100% sin anomalías ni duplicados detectados.`;
  }

  const highCount = anomalies.filter((a) => a.severity === 'high').length;
  const mediumCount = anomalies.filter((a) => a.severity === 'medium').length;
  return `Archivo "${fileName}": ${validRows}/${totalRows} filas válidas (${qualityScore}% de calidad). Se detectaron ${errorRows} filas con incidencias (${highCount} críticas, ${mediumCount} medias) y ${duplicateRows} duplicados.`;
}
