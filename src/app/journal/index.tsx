import { router } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/components/button';
import { EntryCard } from '@/components/journal/entry-card';
import { dateLabel, useJournal } from '@/components/journal/store';
import { FeatureScreen } from '@/components/journal/ui';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

export default function JournalScreen() {
  const { entries, status } = useJournal();
  const theme = useTheme();

  return (
    <FeatureScreen
      title="Journal"
      subtitle="Write, reflect, and track your daily life."
      icon={require('@/assets/images/dashboard/journal.png')}
      footer={<Button label="+ New Entry" disabled={status !== 'ready'} onPress={() => router.push('/journal/write')} />}>
      <Button label="Search Journal" variant="outline" onPress={() => router.push('/journal/search')} />
      {status !== 'ready' || !entries.length ? (
        <ThemedText themeColor="textSecondary">
          {status === 'loading' ? 'Loading your journal…' : status === 'error' ? 'Your journal could not be loaded.' : 'Your entries will appear here once you start writing.'}
        </ThemedText>
      ) : entries.map((entry, index) => {
        const date = dateLabel(entry.date);
        return (
          <View key={entry.id} style={{ gap: 8, borderLeftWidth: 1, borderColor: theme.divider, paddingLeft: 12 }}>
            {(!index || date !== dateLabel(entries[index - 1].date)) && (
              <ThemedText type="smallBold" style={{ backgroundColor: theme.tile, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12 }}>
                {date}
              </ThemedText>
            )}
            <EntryCard entry={entry} />
          </View>
        );
      })}
    </FeatureScreen>
  );
}
