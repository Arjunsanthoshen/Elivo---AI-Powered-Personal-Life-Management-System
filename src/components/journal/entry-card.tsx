import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { dateLabel, type Entry, timeLabel } from './store';

function highlighted(text: string, query: string, backgroundColor: string) {
  if (!query) return text;
  const lower = text.toLowerCase();
  const segments = [];
  let cursor = 0;
  for (let match = lower.indexOf(query); match !== -1; match = lower.indexOf(query, cursor)) {
    segments.push(text.slice(cursor, match));
    cursor = match + query.length;
    segments.push(<ThemedText key={match} style={{ backgroundColor, fontSize: 14, fontWeight: '700' }}>{text.slice(match, cursor)}</ThemedText>);
  }
  return [...segments, text.slice(cursor)];
}

export function EntryCard({ entry, showDate = false, query = '' }: { entry: Entry; showDate?: boolean; query?: string }) {
  const surface = useCardStyle();
  const theme = useTheme();
  const match = query ? entry.body.toLowerCase().indexOf(query) : -1;
  const start = match > 45 ? match - 20 : 0;
  const preview = (start ? '…' : '') + entry.body.slice(start);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/journal/write', params: { id: entry.id } })}
      style={({ pressed }) => [surface, {
        flexDirection: 'row', gap: 12, padding: 14, alignItems: 'center', opacity: pressed ? 0.7 : 1,
      }]}>
      <Image source={require('@/assets/images/dashboard/file.png')} style={{ width: 26, height: 26 }} />
      <View style={{ flex: 1, gap: 3 }}>
        <ThemedText type="smallBold">{highlighted(entry.title, query, theme.tile)}</ThemedText>
        <ThemedText type="small" numberOfLines={2}>{highlighted(preview, query, theme.tile)}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {showDate ? dateLabel(entry.date) + ' · ' : ''}{timeLabel(entry.date)}
        </ThemedText>
      </View>
      <ThemedText themeColor="accent">›</ThemedText>
    </Pressable>
  );
}
