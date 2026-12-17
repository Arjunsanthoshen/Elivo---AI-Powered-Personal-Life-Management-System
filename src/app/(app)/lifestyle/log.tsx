import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useLifestyle } from '@/components/lifestyle/store';
import { localDateKey, type DailyHabitRecord } from '@/components/lifestyle/data';
import { LifestyleFrame, LifestyleGlyph, PageIntro, StatusNotice, type LifestyleIcon } from '@/components/lifestyle/ui';
import { Typography } from '@/constants/theme';
import { useAppearance, useTheme } from '@/hooks/use-theme';

type FormValues = { sleepHours: string; sleepMinutes: string; steps: string; waterLitres: string; exerciseMinutes: string };
type FieldErrors = Partial<Record<keyof FormValues | 'form', string>>;
const emptyValues: FormValues = { sleepHours: '', sleepMinutes: '', steps: '', waterLitres: '', exerciseMinutes: '' };

function digits(value: string, maxLength = 7) { return value.replace(/\D/g, '').slice(0, maxLength); }
function decimal(value: string) {
  const cleaned = value.replace(/[^\d.]/g, '');
  const [whole, ...fraction] = cleaned.split('.');
  return fraction.length ? `${whole}.${fraction.join('')}` : whole;
}

export default function LogLifestyleHabitsScreen() {
  const { records, ready, storageError, saveRecord } = useLifestyle();
  const [today, setToday] = useState(localDateKey());
  useEffect(() => {
    const timer = setInterval(() => setToday(localDateKey()), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!ready) return <LifestyleFrame back><StatusNotice>Loading today’s saved values…</StatusNotice></LifestyleFrame>;
  return <LogHabitForm key={today} today={today} records={records} storageError={storageError} saveRecord={saveRecord} />;
}

function LogHabitForm({ today, records, storageError, saveRecord }: {
  today: string;
  records: DailyHabitRecord[];
  storageError: boolean;
  saveRecord: (record: DailyHabitRecord) => Promise<boolean>;
}) {
  const theme = useTheme();
  const { scheme } = useAppearance();
  const [values, setValues] = useState<FormValues>(() => {
    const record = records.find((item) => item.date === today);
    return record ? fromRecord(record) : emptyValues;
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  function update<K extends keyof FormValues>(key: K, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
    setErrors((previous) => ({ ...previous, [key]: undefined, form: undefined }));
    setSaveError('');
  }

  async function submit() {
    Keyboard.dismiss();
    const parsed = validate(values, today);
    setErrors(parsed.errors);
    if (!parsed.record) return;
    setSaving(true);
    const saved = await saveRecord(parsed.record);
    setSaving(false);
    if (saved) router.dismissTo('/lifestyle');
    else setSaveError('Your changes are available for this session, but could not be saved on this device. Please try again.');
  }

  const fields: { icon: LifestyleIcon; label: string; value: string; onChange: (value: string) => void; placeholder: string; keyboardType: 'number-pad' | 'decimal-pad'; error?: string; secondary?: string }[] = [
    { icon: 'bed', label: 'Sleep', value: values.sleepHours, onChange: (value) => update('sleepHours', digits(value, 2)), placeholder: 'Hours', keyboardType: 'number-pad', error: errors.sleepHours },
    { icon: 'walk', label: 'Steps', value: values.steps, onChange: (value) => update('steps', digits(value, 7)), placeholder: 'Enter steps', keyboardType: 'number-pad', error: errors.steps },
    { icon: 'water', label: 'Water', value: values.waterLitres, onChange: (value) => update('waterLitres', decimal(value).slice(0, 7)), placeholder: 'Litres', keyboardType: 'decimal-pad', error: errors.waterLitres },
    { icon: 'exercise', label: 'Exercise', secondary: 'Duration', value: values.exerciseMinutes, onChange: (value) => update('exerciseMinutes', digits(value, 4)), placeholder: 'Minutes', keyboardType: 'number-pad', error: errors.exerciseMinutes },
  ];

  return (
    <LifestyleFrame back>
      <PageIntro title="Log Today’s Habits" description="Update your daily progress. You can edit any value before saving." icon="checklist" />
      {storageError && <StatusNotice error>Local storage is unavailable. Entries may only last for this session.</StatusNotice>}

      <View style={styles.cards}>
        <View style={[styles.habitCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <View style={[styles.iconWrap, { backgroundColor: theme.tile }]}><LifestyleGlyph name="bed" size={23} /></View>
          <View style={styles.labelBlock}>
            <ThemedText style={styles.label}>Sleep</ThemedText>
            <ThemedText themeColor="textSecondary" style={Typography.compact}>Duration</ThemedText>
          </View>
          <View style={styles.sleepInputs}>
            <Input value={values.sleepHours} onChangeText={(value) => update('sleepHours', digits(value, 2))} placeholder="h" keyboardType="number-pad" label="Sleep hours" scheme={scheme} />
            <ThemedText themeColor="textSecondary">:</ThemedText>
            <Input value={values.sleepMinutes} onChangeText={(value) => update('sleepMinutes', digits(value, 2))} placeholder="m" keyboardType="number-pad" label="Sleep minutes" scheme={scheme} />
          </View>
          <ThemedText themeColor="textSecondary" style={styles.unit}>h  m</ThemedText>
        </View>
        {!!errors.sleepHours && <ErrorText>{errors.sleepHours}</ErrorText>}
        {!!errors.sleepMinutes && <ErrorText>{errors.sleepMinutes}</ErrorText>}

        {fields.slice(1).map((field) => (
          <View key={field.label}>
            <View style={[styles.habitCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
              <View style={[styles.iconWrap, { backgroundColor: theme.tile }]}><LifestyleGlyph name={field.icon} size={23} /></View>
              <View style={styles.labelBlock}>
                <ThemedText style={styles.label}>{field.label}</ThemedText>
                {field.secondary && <ThemedText themeColor="textSecondary" style={Typography.compact}>{field.secondary}</ThemedText>}
              </View>
              <Input value={field.value} onChangeText={field.onChange} placeholder={field.placeholder} keyboardType={field.keyboardType} label={field.label} scheme={scheme} />
              <ThemedText themeColor="textSecondary" style={styles.unit}>{field.label === 'Water' ? 'L' : field.label === 'Exercise' ? 'min' : ''}</ThemedText>
            </View>
            {!!field.error && <ErrorText>{field.error}</ErrorText>}
          </View>
        ))}
      </View>

      {!!errors.form && <ThemedText themeColor="error" accessibilityRole="alert" style={Typography.caption}>{errors.form}</ThemedText>}
      {!!saveError && <StatusNotice error>{saveError}</StatusNotice>}
      <Button label={saving ? 'Saving…' : 'Save Habits'} onPress={submit} disabled={saving} />
    </LifestyleFrame>
  );
}

function Input({ value, onChangeText, placeholder, keyboardType, label, scheme }: { value: string; onChangeText: (value: string) => void; placeholder: string; keyboardType: 'number-pad' | 'decimal-pad'; label: string; scheme: 'light' | 'dark' }) {
  const theme = useTheme();
  return (
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={theme.placeholder}
      selectionColor={theme.accent}
      keyboardAppearance={scheme}
      keyboardType={keyboardType}
      returnKeyType="done"
      maxLength={7}
      style={[styles.input, { color: theme.text, borderColor: theme.inputBorder, backgroundColor: theme.input }]}
    />
  );
}

function ErrorText({ children }: { children: string }) {
  return <ThemedText themeColor="error" accessibilityRole="alert" style={styles.error}>{children}</ThemedText>;
}

function fromRecord(record: DailyHabitRecord): FormValues {
  return {
    sleepHours: record.sleepMinutes === null ? '' : String(Math.floor(record.sleepMinutes / 60)),
    sleepMinutes: record.sleepMinutes === null ? '' : String(record.sleepMinutes % 60),
    steps: record.steps === null ? '' : String(record.steps),
    waterLitres: record.waterMillilitres === null ? '' : String(record.waterMillilitres / 1000),
    exerciseMinutes: record.exerciseMinutes === null ? '' : String(record.exerciseMinutes),
  };
}

function validate(values: FormValues, date: string): { record?: DailyHabitRecord; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const hours = values.sleepHours === '' ? 0 : Number(values.sleepHours);
  const sleepRemainder = values.sleepMinutes === '' ? 0 : Number(values.sleepMinutes);
  let sleepMinutes: number | null = null;
  if (values.sleepHours !== '' || values.sleepMinutes !== '') {
    if (!Number.isInteger(hours) || hours < 0 || hours > 24 || !Number.isInteger(sleepRemainder) || sleepRemainder < 0 || sleepRemainder > 59 || (hours === 24 && sleepRemainder > 0)) {
      errors.sleepHours = 'Enter a sleep duration from 0 to 24 hours.';
    } else sleepMinutes = hours * 60 + sleepRemainder;
  }

  const steps = values.steps === '' ? null : Number(values.steps);
  if (steps !== null && (!Number.isInteger(steps) || steps < 0 || steps > 1_000_000)) errors.steps = 'Enter a whole step count from 0 to 1,000,000.';

  const litres = values.waterLitres === '' ? null : Number(values.waterLitres);
  if (litres !== null && (!Number.isFinite(litres) || litres < 0 || litres > 100)) errors.waterLitres = 'Enter a water amount from 0 to 100 litres.';

  const exercise = values.exerciseMinutes === '' ? null : Number(values.exerciseMinutes);
  if (exercise !== null && (!Number.isInteger(exercise) || exercise < 0 || exercise > 1440)) errors.exerciseMinutes = 'Enter exercise duration from 0 to 1,440 minutes.';

  const record: DailyHabitRecord = {
    date,
    sleepMinutes,
    steps: errors.steps ? null : steps,
    waterMillilitres: errors.waterLitres ? null : litres === null ? null : Math.round(litres * 1000),
    exerciseMinutes: errors.exerciseMinutes ? null : exercise,
  };
  if (record.sleepMinutes === null && record.steps === null && record.waterMillilitres === null && record.exerciseMinutes === null && Object.keys(errors).length === 0) {
    errors.form = 'Add at least one habit value before saving.';
  }
  return Object.keys(errors).length ? { errors } : { record, errors };
}

const styles = StyleSheet.create({
  cards: { gap: 12 },
  habitCard: { minHeight: 75, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, padding: 11, flexDirection: 'row', alignItems: 'center', gap: 9 },
  iconWrap: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  labelBlock: { flex: 1, minWidth: 42, gap: 2 },
  label: { fontSize: 14, fontWeight: '700' },
  sleepInputs: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  input: { width: 70, minHeight: 42, borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, textAlign: 'center', fontSize: 14 },
  unit: { ...Typography.compact, minWidth: 20, textAlign: 'right' },
  error: { ...Typography.compact, paddingTop: 3, paddingHorizontal: 4 },
});
