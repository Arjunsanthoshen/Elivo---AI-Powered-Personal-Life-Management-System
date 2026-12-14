import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

export type SymbolIcon = {
  ios: SFSymbol;
  android: AndroidSymbol;
};

export type TrendPoint = {
  date: string;
  value: number;
};

export type Biomarker = {
  id: string;
  recordId: string;
  name: string;
  date: string;
  value: string;
  unit: string;
  icon: SymbolIcon;
  yMin: number;
  yMax: number;
  yStep: number;
  referenceRange: string;
  series: TrendPoint[];
};

export type HealthRecord = {
  id: string;
  title: string;
  recordDate: string;
  icon: SymbolIcon;
  fileName: string;
  fileSource: string;
  fileSize: string;
  summaryNotes: string[];
  biomarkerIds: string[];
};

export const initialBiomarkers: Biomarker[] = [
  {
    id: 'hemoglobin',
    recordId: 'blood-test',
    name: 'Hemoglobin',
    date: '12 Mar 2025',
    value: '14.2',
    unit: 'g/dL',
    icon: { ios: 'flask.fill', android: 'science' },
    yMin: 11,
    yMax: 17,
    yStep: 1.5,
    referenceRange: '13.5 – 17.5 g/dL',
    series: [
      { date: '10 Jan 2025', value: 13.6 },
      { date: '12 Feb 2025', value: 13.9 },
      { date: '12 Mar 2025', value: 14.2 },
    ],
  },
  {
    id: 'total-cholesterol',
    recordId: 'blood-test',
    name: 'Total Cholesterol',
    date: '12 Mar 2025',
    value: '182',
    unit: 'mg/dL',
    icon: { ios: 'drop.fill', android: 'water_drop' },
    yMin: 140,
    yMax: 220,
    yStep: 20,
    referenceRange: '< 200 mg/dL (Desirable)',
    series: [
      { date: '10 Jan 2025', value: 198 },
      { date: '12 Feb 2025', value: 190 },
      { date: '12 Mar 2025', value: 182 },
    ],
  },
  {
    id: 'triglycerides',
    recordId: 'blood-test',
    name: 'Triglycerides',
    date: '12 Mar 2025',
    value: '128',
    unit: 'mg/dL',
    icon: { ios: 'circle.hexagongrid.fill', android: 'grain' },
    yMin: 100,
    yMax: 180,
    yStep: 20,
    referenceRange: '< 150 mg/dL (Normal)',
    series: [
      { date: '10 Jan 2025', value: 148 },
      { date: '12 Feb 2025', value: 136 },
      { date: '12 Mar 2025', value: 128 },
    ],
  },
  {
    id: 'iop',
    recordId: 'eye-exam',
    name: 'Intraocular Pressure',
    date: '05 Feb 2025',
    value: '14',
    unit: 'mmHg',
    icon: { ios: 'eye.fill', android: 'visibility' },
    yMin: 10,
    yMax: 22,
    yStep: 3,
    referenceRange: '10 – 21 mmHg',
    series: [
      { date: '15 Aug 2024', value: 16 },
      { date: '10 Nov 2024', value: 15 },
      { date: '05 Feb 2025', value: 14 },
    ],
  },
  {
    id: 'sphere-od',
    recordId: 'eye-exam',
    name: 'Right Eye Sphere',
    date: '05 Feb 2025',
    value: '-1.25',
    unit: 'D',
    icon: { ios: 'eyeglasses', android: 'eyeglasses' },
    yMin: -2.0,
    yMax: 0,
    yStep: 0.5,
    referenceRange: 'Stable prescription',
    series: [
      { date: '15 Aug 2024', value: -1.0 },
      { date: '10 Nov 2024', value: -1.25 },
      { date: '05 Feb 2025', value: -1.25 },
    ],
  },
];

export const initialHealthRecords: HealthRecord[] = [
  {
    id: 'blood-test',
    title: 'Blood Test',
    recordDate: '12 Mar 2025',
    icon: { ios: 'drop.fill', android: 'water_drop' },
    fileName: 'Blood_Test_Report.pdf',
    fileSource: 'Uploaded Report',
    fileSize: '1.2 MB',
    summaryNotes: [
      'Complete Blood Count & Lipid Profile',
      'Fasting sample collected at 8:15 AM',
      'All extracted markers within target range',
    ],
    biomarkerIds: ['hemoglobin', 'total-cholesterol', 'triglycerides'],
  },
  {
    id: 'eye-exam',
    title: 'Eye Exam',
    recordDate: '05 Feb 2025',
    icon: { ios: 'eye.fill', android: 'visibility' },
    fileName: 'Eye_Exam_Report.pdf',
    fileSource: 'Uploaded Report',
    fileSize: '840 KB',
    summaryNotes: [
      'Comprehensive Optometry & Tonometry Check',
      'Retinal scan normal, no signs of strain',
      'Annual follow-up recommended in Feb 2026',
    ],
    biomarkerIds: ['iop', 'sphere-od'],
  },
];

export function getHealthRecord(id?: string): HealthRecord {
  return initialHealthRecords.find((record) => record.id === id) ?? initialHealthRecords[0];
}

export function getBiomarker(id?: string): Biomarker {
  return (
    initialBiomarkers.find((item) => item.id === id) ??
    initialBiomarkers.find((item) => item.id === 'total-cholesterol')!
  );
}
