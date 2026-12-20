import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

export type SymbolIcon = {
  ios: SFSymbol;
  android: AndroidSymbol;
};

export type ReviewStatus = 'pending' | 'verified' | 'dismissed';
export type ProcessingStatus = 'uploaded' | 'processing' | 'completed' | 'failed';
export type OverallReportStatus = 'pending' | 'verified' | 'processing' | 'failed';

export const NON_DIAGNOSTIC_DISCLAIMER =
  'For tracking and informational use only — not a medical diagnosis.';

export type FamilyProfile = {
  id: string; // 'self' represents family_profile_id = null
  label: string;
  full_name: string;
  relationship: string;
};

export const SELF_PROFILE: FamilyProfile = {
  id: 'self',
  label: 'Self (Me)',
  full_name: 'Self',
  relationship: 'Self',
};

export type HealthDocument = {
  id: string;
  owner_user_id: string;
  family_profile_id: string | null;
  title: string;
  document_type: string;
  storage_path: string;
  mime_type: string;
  file_size_bytes: number;
  processing_status: ProcessingStatus;
  uploaded_at: string;
  updated_at: string | null;
};

export type HealthMeasurement = {
  id: string;
  owner_user_id: string;
  source_document_id: string;
  measurement_name: string;
  numeric_value: number | null;
  text_value: string | null;
  unit: string | null;
  measured_on: string | null;
  review_status: ReviewStatus;
  created_at: string | null;
};

export type TrendPoint = {
  date: string;
  value: number;
};

export type NumericTrendSeries = {
  metric_name: string;
  unit: string;
  yMin: number;
  yMax: number;
  yStep: number;
  series: TrendPoint[];
};

export type NumericMetricOption = {
  measurement_name: string;
  unit: string;
  key: string;
  count: number;
};

export function formatRecordDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function filenameFromPath(storagePath: string, fallbackTitle: string): string {
  const part = storagePath.split('/').pop() ?? '';
  // Strip leading "<uuid>-" prefix if present
  const cleaned = part.replace(/^[0-9a-fA-F-]{36}-/, '');
  return cleaned || `${fallbackTitle.replace(/\s+/g, '_')}.pdf`;
}

export function computeOverallStatus(
  processingStatus: ProcessingStatus,
  measurements: HealthMeasurement[],
): { status: OverallReportStatus; pendingCount: number } {
  const pendingCount = measurements.filter((m) => m.review_status === 'pending').length;
  if (processingStatus === 'uploaded' || processingStatus === 'processing') {
    return { status: 'processing', pendingCount };
  }
  if (processingStatus === 'failed') {
    return { status: 'failed', pendingCount };
  }
  if (pendingCount > 0) {
    return { status: 'pending', pendingCount };
  }
  return { status: 'verified', pendingCount: 0 };
}

export function primaryDocumentDate(
  doc: HealthDocument,
  measurements: HealthMeasurement[],
): string {
  const dates = measurements
    .map((m) => m.measured_on)
    .filter((d): d is string => Boolean(d))
    .sort();
  if (dates.length > 0) return dates[0];
  return doc.uploaded_at;
}

export function documentIcon(documentType: string): SymbolIcon {
  const t = documentType.toLowerCase();
  if (t.includes('eye')) return { ios: 'eye.fill', android: 'visibility' };
  if (t.includes('lipid') || t.includes('cardio') || t.includes('ecg')) {
    return { ios: 'waveform.path.ecg', android: 'monitor_heart' };
  }
  return { ios: 'drop.fill', android: 'water_drop' };
}

export function measurementIcon(metricName: string): SymbolIcon {
  const m = metricName.toLowerCase();
  if (m.includes('cholesterol') || m.includes('glucose') || m.includes('sugar')) {
    return { ios: 'drop.fill', android: 'water_drop' };
  }
  if (m.includes('eye') || m.includes('visual') || m.includes('acuity')) {
    return { ios: 'eye.fill', android: 'visibility' };
  }
  if (m.includes('triglyceride')) {
    return { ios: 'circle.hexagongrid.fill', android: 'grain' };
  }
  return { ios: 'flask.fill', android: 'science' };
}

export function formatMeasurementDisplay(item: HealthMeasurement): string {
  if (item.numeric_value !== null) {
    return item.unit ? `${item.numeric_value} ${item.unit}` : String(item.numeric_value);
  }
  return item.text_value ?? '—';
}

export function buildNumericTrendSeries(
  measurements: HealthMeasurement[],
  metricName: string,
  unit: string,
): NumericTrendSeries | null {
  const numericPoints = measurements
    .filter(
      (m) =>
        m.measurement_name === metricName &&
        (m.unit ?? '') === unit &&
        m.numeric_value !== null &&
        m.measured_on !== null,
    )
    .sort(
      (a, b) =>
        new Date(a.measured_on as string).getTime() - new Date(b.measured_on as string).getTime(),
    );

  if (numericPoints.length === 0) return null;

  const values = numericPoints.map((p) => p.numeric_value as number);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);

  const padding = Math.max((rawMax - rawMin) * 0.35, 2);
  const yMin = Math.floor(rawMin - padding);
  const yMax = Math.ceil(rawMax + padding);
  const yStep = Number(((yMax - yMin) / 4).toFixed(1)) || 1;

  return {
    metric_name: metricName,
    unit,
    yMin,
    yMax,
    yStep,
    series: numericPoints.map((p) => ({
      date: formatRecordDate(p.measured_on),
      value: p.numeric_value as number,
    })),
  };
}
