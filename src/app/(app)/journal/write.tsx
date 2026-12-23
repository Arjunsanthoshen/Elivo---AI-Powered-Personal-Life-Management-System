import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/button';
import { type Entry, useJournal } from '@/components/journal/store';
import { FeatureScreen, Field } from '@/components/journal/ui';
import { ThemedText } from '@/components/themed-text';
import { displayFromLocalDate, parseDisplayDate } from '@/lib/date';

const limit = 500;

function localParts(timestamp: number) {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return [displayFromLocalDate(date), `${hh}:${mm}` as string] as const;
}

export default function WriteEntry() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { entries, status } = useJournal();
  const entry = entries.find((item) => item.id === id);
  if (status === 'ready' && (!id || entry)) return <Editor key={id ?? 'new'} entry={entry} />;
  return (
    <FeatureScreen title="Write Entry" subtitle="Capture your thoughts, plans, and moments." icon={require('@/assets/images/dashboard/journal.png')}>
      <ThemedText>{status === 'loading' ? 'Loading…' : 'This entry is unavailable.'}</ThemedText>
    </FeatureScreen>
  );
}

function Editor({ entry }: { entry?: Entry }) {
  const { save } = useJournal();
  const [initial] = useState(() => entry?.date ?? Date.now());
  const [title, setTitle] = useState(entry?.title ?? '');
  const [body, setBody] = useState(entry?.body ?? '');
  const [day, setDay] = useState(localParts(initial)[0]);
  const [time, setTime] = useState(localParts(initial)[1]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit() {
    if (saving || !title.trim() || !body.trim()) return;
    const isoDay = parseDisplayDate(day);
    const date = isoDay ? new Date(isoDay + 'T' + time).getTime() : Number.NaN;
    if (!isoDay || !Number.isFinite(date) || localParts(date).join(' ') !== day.trim() + ' ' + time) {
      setError('Enter a valid date and time using DD-MM-YYYY and HH:MM (24-hour time).');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await save({ id: entry?.id ?? initial + '-' + Math.random().toString(36).slice(2), title: title.trim(), body: body.trim(), date });
      if (router.canGoBack()) router.back();
      else router.replace('/journal');
    } catch {
      setError('Could not save your entry. Please try again.');
      setSaving(false);
    }
  }

  return (
    <FeatureScreen title={entry ? 'Edit Entry' : 'Write Entry'} subtitle="Capture your thoughts, plans, and moments."
      icon={require('@/assets/images/dashboard/journal.png')}
      footer={<Button label={saving ? 'Saving…' : 'Save Entry'} disabled={saving || !title.trim() || !body.trim()} onPress={submit} />}>
      <ThemedText type="smallBold">Title</ThemedText>
      <Field accessibilityLabel="Title" placeholder="Give your entry a title" value={title} onChangeText={setTitle} maxLength={100} />
      <ThemedText type="smallBold">Date &amp; Time</ThemedText>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Field style={{ flex: 1 }} accessibilityLabel="Date, DD-MM-YYYY" placeholder="DD-MM-YYYY" value={day} onChangeText={setDay} maxLength={10} />
        <Field style={{ flex: 1 }} accessibilityLabel="Time, 24-hour HH:MM" placeholder="HH:MM" value={time} onChangeText={setTime} maxLength={5} />
      </View>
      <ThemedText type="smallBold">Entry</ThemedText>
      <Field multiline accessibilityLabel="Entry" placeholder="What’s on your mind?" value={body} onChangeText={setBody} maxLength={limit}
        style={{ minHeight: 160, paddingVertical: 12, textAlignVertical: 'top' }} />
      <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'right' }}>{body.length} / {limit}</ThemedText>
      {!!error && <ThemedText accessibilityLiveRegion="polite" themeColor="error">{error}</ThemedText>}
    </FeatureScreen>
  );
}
