import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

export type SymbolIcon = {
  ios: SFSymbol;
  android: AndroidSymbol;
};

export type ReviewStatus = 'verified' | 'pending_review';

export type FamilyProfile = {
  id: string;
  label: string;
  name: string;
  relationship: string;
};

export type HealthDocument = {
  id: string;
  family_profile_id: string;
  title: string;
  record_date: string;
  file_name: string;
  file_source: string;
  file_size: string;
  review_status: ReviewStatus;
  icon: SymbolIcon;
  summary_notes: string[];
};

export type HealthMeasurement = {
  id: string;
  document_id: string;
  family_profile_id: string;
  metric_name: string;
  recorded_at: string;
  numeric_value: number | null;
  unit: string | null;
  text_value: string | null;
  review_status: ReviewStatus;
  reference_range?: string;
  icon: SymbolIcon;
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
  referenceRange: string;
  series: TrendPoint[];
};

// Clearly separated sample data used when Supabase tables are empty or unavailable.
export const sampleFamilyProfiles: FamilyProfile[] = [
  { id: 'self', label: 'Self (Me)', name: 'Sam Thomas', relationship: 'Self' },
  { id: 'amma', label: 'Amma (Mother)', name: 'Mary Thomas', relationship: 'Mother' },
  { id: 'achan', label: 'Achan (Father)', name: 'Thomas George', relationship: 'Father' },
];

export const sampleHealthDocuments: HealthDocument[] = [
  {
    id: 'blood-test-self',
    family_profile_id: 'self',
    title: 'Blood Test',
    record_date: '12 Mar 2025',
    file_name: 'Blood_Test_Report.pdf',
    file_source: 'Uploaded Report',
    file_size: '1.2 MB',
    review_status: 'verified',
    icon: { ios: 'drop.fill', android: 'water_drop' },
    summary_notes: [
      'Complete Blood Count & Lipid Profile',
      'Fasting sample collected at 8:15 AM',
      'All extracted markers verified by user',
    ],
  },
  {
    id: 'eye-exam-self',
    family_profile_id: 'self',
    title: 'Eye Exam',
    record_date: '05 Feb 2025',
    file_name: 'Eye_Exam_Report.pdf',
    file_source: 'Uploaded Report',
    file_size: '840 KB',
    review_status: 'pending_review',
    icon: { ios: 'eye.fill', android: 'visibility' },
    summary_notes: [
      'Comprehensive Optometry & Tonometry Check',
      'Visual acuity and retinal notes extracted',
      'Pending user verification',
    ],
  },
  {
    id: 'lipid-panel-self',
    family_profile_id: 'self',
    title: 'Lipid Panel',
    record_date: '12 Feb 2025',
    file_name: 'Lipid_Panel_Feb2025.pdf',
    file_source: 'Uploaded Report',
    file_size: '960 KB',
    review_status: 'verified',
    icon: { ios: 'waveform.path.ecg', android: 'monitor_heart' },
    summary_notes: [
      'Routine lipid follow-up panel',
      'Total Cholesterol trending downward since Jan 2025',
    ],
  },
  {
    id: 'blood-test-amma',
    family_profile_id: 'amma',
    title: 'Blood Test',
    record_date: '02 Mar 2025',
    file_name: 'Amma_Blood_Test_Mar2025.pdf',
    file_source: 'Uploaded Report',
    file_size: '1.1 MB',
    review_status: 'pending_review',
    icon: { ios: 'drop.fill', android: 'water_drop' },
    summary_notes: [
      'Fasting blood glucose & CBC panel',
      'Awaiting review of extracted lab values',
    ],
  },
  {
    id: 'lipid-panel-achan',
    family_profile_id: 'achan',
    title: 'Lipid Panel',
    record_date: '18 Feb 2025',
    file_name: 'Achan_Lipid_Panel.pdf',
    file_source: 'Uploaded Report',
    file_size: '1.0 MB',
    review_status: 'verified',
    icon: { ios: 'waveform.path.ecg', android: 'monitor_heart' },
    summary_notes: [
      'Annual cardiac & lipid screening',
      'Reviewed and confirmed',
    ],
  },
];

export const sampleHealthMeasurements: HealthMeasurement[] = [
  // Self — Blood Test (12 Mar 2025)
  {
    id: 'm-hb-mar',
    document_id: 'blood-test-self',
    family_profile_id: 'self',
    metric_name: 'Hemoglobin',
    recorded_at: '12 Mar 2025',
    numeric_value: 14.2,
    unit: 'g/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '13.5 – 17.5 g/dL',
    icon: { ios: 'flask.fill', android: 'science' },
  },
  {
    id: 'm-chol-mar',
    document_id: 'blood-test-self',
    family_profile_id: 'self',
    metric_name: 'Total Cholesterol',
    recorded_at: '12 Mar 2025',
    numeric_value: 182,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '< 200 mg/dL',
    icon: { ios: 'drop.fill', android: 'water_drop' },
  },
  {
    id: 'm-trig-mar',
    document_id: 'blood-test-self',
    family_profile_id: 'self',
    metric_name: 'Triglycerides',
    recorded_at: '12 Mar 2025',
    numeric_value: 128,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'pending_review',
    reference_range: '< 150 mg/dL',
    icon: { ios: 'circle.hexagongrid.fill', android: 'grain' },
  },
  // Self — Historical points for trends
  {
    id: 'm-chol-feb',
    document_id: 'lipid-panel-self',
    family_profile_id: 'self',
    metric_name: 'Total Cholesterol',
    recorded_at: '12 Feb 2025',
    numeric_value: 190,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '< 200 mg/dL',
    icon: { ios: 'drop.fill', android: 'water_drop' },
  },
  {
    id: 'm-chol-jan',
    document_id: 'lipid-panel-self',
    family_profile_id: 'self',
    metric_name: 'Total Cholesterol',
    recorded_at: '10 Jan 2025',
    numeric_value: 198,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '< 200 mg/dL',
    icon: { ios: 'drop.fill', android: 'water_drop' },
  },
  {
    id: 'm-hb-feb',
    document_id: 'lipid-panel-self',
    family_profile_id: 'self',
    metric_name: 'Hemoglobin',
    recorded_at: '12 Feb 2025',
    numeric_value: 13.9,
    unit: 'g/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '13.5 – 17.5 g/dL',
    icon: { ios: 'flask.fill', android: 'science' },
  },
  {
    id: 'm-hb-jan',
    document_id: 'lipid-panel-self',
    family_profile_id: 'self',
    metric_name: 'Hemoglobin',
    recorded_at: '10 Jan 2025',
    numeric_value: 13.6,
    unit: 'g/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '13.5 – 17.5 g/dL',
    icon: { ios: 'flask.fill', android: 'science' },
  },
  {
    id: 'm-trig-feb',
    document_id: 'lipid-panel-self',
    family_profile_id: 'self',
    metric_name: 'Triglycerides',
    recorded_at: '12 Feb 2025',
    numeric_value: 136,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '< 150 mg/dL',
    icon: { ios: 'circle.hexagongrid.fill', android: 'grain' },
  },
  {
    id: 'm-trig-jan',
    document_id: 'lipid-panel-self',
    family_profile_id: 'self',
    metric_name: 'Triglycerides',
    recorded_at: '10 Jan 2025',
    numeric_value: 148,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '< 150 mg/dL',
    icon: { ios: 'circle.hexagongrid.fill', android: 'grain' },
  },
  // Self — Eye Exam (includes text_value-only measurement)
  {
    id: 'm-eye-va',
    document_id: 'eye-exam-self',
    family_profile_id: 'self',
    metric_name: 'Visual Acuity',
    recorded_at: '05 Feb 2025',
    numeric_value: null,
    unit: null,
    text_value: '20/20 (Corrected)',
    review_status: 'pending_review',
    reference_range: '20/20',
    icon: { ios: 'eye.fill', android: 'visibility' },
  },
  {
    id: 'm-eye-iop',
    document_id: 'eye-exam-self',
    family_profile_id: 'self',
    metric_name: 'Intraocular Pressure',
    recorded_at: '05 Feb 2025',
    numeric_value: 14,
    unit: 'mmHg',
    text_value: null,
    review_status: 'verified',
    reference_range: '10 – 21 mmHg',
    icon: { ios: 'gauge.with.dots.needle.33percent', android: 'speed' },
  },
  // Amma
  {
    id: 'm-amma-glu',
    document_id: 'blood-test-amma',
    family_profile_id: 'amma',
    metric_name: 'Fasting Glucose',
    recorded_at: '02 Mar 2025',
    numeric_value: 104,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'pending_review',
    reference_range: '70 – 99 mg/dL',
    icon: { ios: 'drop.fill', android: 'water_drop' },
  },
  {
    id: 'm-amma-glu-prev',
    document_id: 'blood-test-amma',
    family_profile_id: 'amma',
    metric_name: 'Fasting Glucose',
    recorded_at: '10 Jan 2025',
    numeric_value: 110,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '70 – 99 mg/dL',
    icon: { ios: 'drop.fill', android: 'water_drop' },
  },
  // Achan
  {
    id: 'm-achan-chol',
    document_id: 'lipid-panel-achan',
    family_profile_id: 'achan',
    metric_name: 'Total Cholesterol',
    recorded_at: '18 Feb 2025',
    numeric_value: 194,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '< 200 mg/dL',
    icon: { ios: 'drop.fill', android: 'water_drop' },
  },
  {
    id: 'm-achan-chol-prev',
    document_id: 'lipid-panel-achan',
    family_profile_id: 'achan',
    metric_name: 'Total Cholesterol',
    recorded_at: '12 Dec 2024',
    numeric_value: 205,
    unit: 'mg/dL',
    text_value: null,
    review_status: 'verified',
    reference_range: '< 200 mg/dL',
    icon: { ios: 'drop.fill', android: 'water_drop' },
  },
];

export function formatMeasurementDisplay(item: HealthMeasurement): string {
  if (item.numeric_value !== null) {
    return item.unit ? `${item.numeric_value} ${item.unit}` : String(item.numeric_value);
  }
  return item.text_value ?? '—';
}

export function buildNumericTrendSeries(
  measurements: HealthMeasurement[],
  metricName: string,
): NumericTrendSeries | null {
  const numericPoints = measurements
    .filter((m) => m.metric_name === metricName && m.numeric_value !== null)
    .sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime());

  if (numericPoints.length === 0) return null;

  const values = numericPoints.map((p) => p.numeric_value as number);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);

  if (metricName === 'Total Cholesterol' && rawMin >= 140 && rawMax <= 220) {
    return {
      metric_name: metricName,
      unit: numericPoints[0].unit ?? 'mg/dL',
      yMin: 140,
      yMax: 220,
      yStep: 20,
      referenceRange: numericPoints[0].reference_range ?? '< 200 mg/dL',
      series: numericPoints.map((p) => ({
        date: p.recorded_at,
        value: p.numeric_value as number,
      })),
    };
  }

  const padding = Math.max((rawMax - rawMin) * 0.35, 2);
  const yMin = Math.floor(rawMin - padding);
  const yMax = Math.ceil(rawMax + padding);
  const yStep = Number(((yMax - yMin) / 4).toFixed(1)) || 1;

  return {
    metric_name: metricName,
    unit: numericPoints[0].unit ?? '',
    yMin,
    yMax,
    yStep,
    referenceRange: numericPoints[0].reference_range ?? 'Standard reference',
    series: numericPoints.map((p) => ({
      date: p.recorded_at,
      value: p.numeric_value as number,
    })),
  };
}
