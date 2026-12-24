const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => {
    assert.ok(name in dependencies, `Missing mock dependency: ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}

const dateUtils = load('src/lib/date.ts');
const docData = load('src/components/documents/data.ts', { '@/lib/date': dateUtils });
const profileFields = load('src/components/profile/fields.ts', {
  '@/auth/validation': { emailError: () => undefined },
  '@/lib/date': dateUtils,
});
const profileService = load('src/components/profile/service.ts', {
  '@/lib/date': dateUtils,
  '@/lib/supabase': { supabase: {} },
});
const remindersData = load('src/components/reminders/data.ts', { '@/lib/date': dateUtils });
const financeModel = load('src/components/finance/model.ts', { '@/lib/date': dateUtils });
const healthData = load('src/components/health/data.ts', {
  '@/components/documents/data': docData,
  '@/lib/date': dateUtils,
});
const familyData = load('src/components/family/data.ts', { '@/lib/date': dateUtils });
const goalsData = load('src/components/goals/data.ts', { '@/lib/date': dateUtils });

test('shared date utilities format ISO dates as DD-MM-YYYY without timezone shifts', () => {
  assert.equal(dateUtils.formatDisplayDate('2026-12-23'), '23-12-2026');
  assert.equal(dateUtils.formatDisplayDate('2000-02-01'), '01-02-2000');
  assert.equal(dateUtils.formatDisplayDate('1990-11-19'), '19-11-1990');
  assert.equal(dateUtils.formatDisplayDate(null, '—'), '—');
  assert.equal(dateUtils.formatDayNumber(remindersData.dayNumber(2026, 0, 1)), '01-01-2026');
  assert.equal(dateUtils.shiftIsoDate('2024-02-28', 1), '2024-02-29');
  assert.equal(dateUtils.shiftIsoDate('2025-02-28', 1), '2025-03-01');
});

test('manual DD-MM-YYYY parsing handles leap years and rejects invalid or non-DD-MM-YYYY dates', () => {
  assert.equal(dateUtils.parseDisplayDate('29-02-2024'), '2024-02-29');
  assert.equal(dateUtils.parseDisplayDate('29-02-2000'), '2000-02-29');
  assert.equal(dateUtils.parseDisplayDate('29-02-2025'), null);
  assert.equal(dateUtils.parseDisplayDate('29-02-1900'), null);
  assert.equal(dateUtils.parseDisplayDate('31-02-2026'), null);
  assert.equal(dateUtils.parseDisplayDate('31-04-2026'), null);
  assert.equal(dateUtils.parseDisplayDate('2026-12-23'), null);
  assert.equal(dateUtils.parseDisplayDate('23/12/2026'), null);
  assert.equal(dateUtils.parseDisplayDate('01-02-25'), null);
});

test('Indian-format extracted dates normalize to ISO YYYY-MM-DD while US-only numeric order is flagged ambiguous', () => {
  assert.deepEqual(dateUtils.normalizeDate('01/02/2000'), { value: '2000-02-01' });
  assert.deepEqual(dateUtils.normalizeDate('05-03-2026'), { value: '2026-03-05' });
  assert.deepEqual(dateUtils.normalizeDate('19.11.1990'), { value: '1990-11-19' });
  assert.deepEqual(dateUtils.normalizeDate('29/02/2024'), { value: '2024-02-29' });
  assert.deepEqual(dateUtils.normalizeDate('17 December 2026'), { value: '2026-12-17' });
  assert.deepEqual(dateUtils.normalizeDate('11/18/2026'), { value: null, note: 'Ambiguous numeric date order' });
  assert.equal(dateUtils.normalizeDate('29/02/2025'), null);
  assert.equal(dateUtils.normalizeDate('31/02/2026'), null);
  assert.equal(dateUtils.normalizeDate('01/02/25'), null);
});

test('profile validation requires DD-MM-YYYY and prevents duplicate date suggestions', () => {
  assert.equal(profileFields.validate('birthDate', '19-11-1990', true), undefined);
  assert.match(profileFields.validate('birthDate', '1990-11-19', true), /DD-MM-YYYY/);
  assert.match(profileFields.validate('birthDate', '29-02-2025', true), /DD-MM-YYYY/);
  assert.match(profileFields.validate('birthDate', '01-01-2099', true), /DD-MM-YYYY/);
  assert.equal(profileFields.validate('graduationDate', '30-06-2027', true), undefined);

  assert.equal(
    profileService.isSameProfileSuggestion(
      { field: 'birthDate', value: '01/02/2000' },
      { birthDate: '2000-02-01' },
    ),
    true,
  );
  assert.equal(
    profileService.isSameProfileSuggestion(
      { field: 'birthDate', value: '2000-02-01' },
      { birthDate: '2000-02-01' },
    ),
    true,
  );
  assert.equal(
    profileService.isSameProfileSuggestion(
      { field: 'birthDate', value: '2000-02-02' },
      { birthDate: '2000-02-01' },
    ),
    false,
  );
});

test('document review preserves original extracted text and converts between DD-MM-YYYY and YYYY-MM-DD', () => {
  const field = {
    id: 'f1',
    document_id: 'd1',
    field_name: 'date_of_birth',
    field_value: '01/02/2000',
    normalized_value: '2000-02-01',
    confidence_score: 0.9,
    page_number: 1,
    review_status: 'pending',
  };
  assert.equal(docData.formatDocumentFieldValue(field.field_name, field.field_value), '01/02/2000');
  assert.equal(docData.documentReviewInitialValue(field), '01-02-2000');
  assert.equal(docData.documentReviewValue(field, '19-11-1990'), '1990-11-19');
  assert.equal(docData.documentReviewDateError(field, '19-11-1990'), undefined);
  assert.match(docData.documentReviewDateError(field, '29-02-2025'), /DD-MM-YYYY/);
});

test('all modules format user-facing dates as DD-MM-YYYY and retain ISO internally', () => {
  assert.equal(remindersData.formatDate(remindersData.dayNumber(2026, 11, 23)), '23-12-2026');
  assert.equal(financeModel.dateLabel('2026-12-23'), '23-12-2026');
  assert.equal(healthData.formatRecordDate('2026-12-23'), '23-12-2026');
  assert.equal(healthData.formatRecordDate(null), '—');
  assert.equal(familyData.formatFamilyDate('2026-12-23'), '23-12-2026');
  assert.equal(familyData.memberAge('invalid-date'), null);
  assert.equal(goalsData.formatGoalDate('2027-06-30'), '30-06-2027');
  assert.equal(goalsData.parseGoalDate('30-06-2027'), '2027-06-30');
  assert.equal(goalsData.parseGoalDate('2027-06-30'), null);
});

test('TypeScript normalizeDate matches Python backend normalize_date across all edge cases', () => {
  const pythonBin = path.join(root, '.venv/bin/python');
  if (!fs.existsSync(pythonBin)) return;

  const samples = [
    '01/02/2000',
    '05-03-2026',
    '19.11.1990',
    '29/02/2024',
    '29/02/2025',
    '29/02/2000',
    '29/02/1900',
    '31/02/2026',
    '11/18/2026',
    '2026-12-23',
    '17 December 2026',
    'Dec 17, 2026',
    '1st January 2026',
    'Wed 30 DEC 2026',
    'Wed, 30 Dec 2026',
    'Wednesday 30 December 2026',
    'Thu. 03 Sept 2026',
    'Wed 31 Feb 2026',
    '01/02/25',
    'not-a-date',
  ];

  const pyScript = `
import json, sys
from app.services.rule_intelligence.normalization import normalize_date
samples = json.loads(sys.argv[1])
out = []
for s in samples:
    res = normalize_date(s)
    out.append(None if res is None else {"value": res.value, "note": res.note})
print(json.dumps(out))
`;
  const pyOut = JSON.parse(
    execFileSync(pythonBin, ['-c', pyScript, JSON.stringify(samples)], {
      cwd: path.join(root, 'backend'),
      encoding: 'utf8',
    }),
  );

  samples.forEach((sample, index) => {
    const tsRes = dateUtils.normalizeDate(sample);
    const normalizedTs = tsRes ? { value: tsRes.value, note: tsRes.note ?? null } : null;
    assert.deepEqual(normalizedTs, pyOut[index], `Mismatch for sample "${sample}"`);
  });
});
