import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog, Row } from '@/components/dashboard/controls';
import { EntryCard } from '@/components/journal/entry-card';
import { dateLabel, useJournal } from '@/components/journal/store';
import { FeatureScreen, Field } from '@/components/journal/ui';
import { ThemedText } from '@/components/themed-text';

const times = ['Any Time', 'Morning', 'Afternoon', 'Evening'] as const;
type Time = typeof times[number];

export default function SearchJournal() {
  const { entries, status } = useJournal();
  const [query, setQuery] = useState('');
  const [date, setDate] = useState('All Dates');
  const [time, setTime] = useState<Time>('Any Time');
  const [filter, setFilter] = useState<'Date' | 'Time'>();
  const needle = query.trim().toLowerCase();
  const results = entries.filter((entry) => {
    const hour = new Date(entry.date).getHours();
    const period = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
    return (date === 'All Dates' || date === dateLabel(entry.date))
      && (time === 'Any Time' || time === period)
      && (entry.title.toLowerCase().includes(needle) || entry.body.toLowerCase().includes(needle));
  });

  return (
    <FeatureScreen title="Search Journal" subtitle="Find your past entries quickly." icon={require('@/assets/images/dashboard/search.png')}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Field accessibilityLabel="Search entries" placeholder="Search entries…" value={query} onChangeText={setQuery} style={{ flex: 1 }} />
        {!!query && <Button label="Clear" variant="neutral" onPress={() => setQuery('')} />}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Button label={date} variant="outline" onPress={() => setFilter('Date')} /></View>
        <View style={{ flex: 1 }}><Button label={time} variant="outline" onPress={() => setFilter('Time')} /></View>
      </View>
      <ThemedText type="smallBold" accessibilityLiveRegion="polite">
        {status === 'loading' ? 'Loading…' : status === 'error' ? 'Your journal could not be loaded.' : results.length + (results.length === 1 ? ' result' : ' results')}
      </ThemedText>
      {status === 'ready' && !results.length && (
        <ThemedText themeColor="textSecondary">No entries match your search. Try a different keyword or change your filters.</ThemedText>
      )}
      {results.map((entry) => <EntryCard key={entry.id} entry={entry} showDate query={needle} />)}
      {filter && (
        <Dialog title={filter} close={() => setFilter(undefined)}>
          {filter === 'Date'
            ? ['All Dates', ...new Set(entries.map((entry) => dateLabel(entry.date)))].map((option) => (
              <Row key={option} title={option} onPress={() => { setDate(option); setFilter(undefined); }} />
            ))
            : times.map((option) => (
              <Row key={option} title={option} onPress={() => { setTime(option); setFilter(undefined); }} />
            ))}
        </Dialog>
      )}
    </FeatureScreen>
  );
}
