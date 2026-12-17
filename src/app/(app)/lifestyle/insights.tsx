import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Dialog } from '@/components/dashboard/controls';
import { useLifestyle } from '@/components/lifestyle/store';
import { getLifestyleSuggestions, type LifestyleSuggestion } from '@/components/lifestyle/recommendations';
import { LifestyleFrame, LifestyleGlyph, PageIntro, StatusNotice } from '@/components/lifestyle/ui';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function LifestyleInsightsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { records, storageError } = useLifestyle();
  const [selected, setSelected] = useState<LifestyleSuggestion | null>(null);
  const suggestions = useMemo(() => getLifestyleSuggestions(records), [records]);
  const loggedDays = records.filter((record) => record.sleepMinutes !== null || record.steps !== null || record.waterMillilitres !== null || record.exerciseMinutes !== null).length;

  return (
    <LifestyleFrame back>
      <PageIntro
        title="Lifestyle Insights"
        description="Simple, supportive ideas to help you build healthy routines."
        icon="insights"
      />
      {storageError && <StatusNotice error>Your saved habit history is temporarily unavailable.</StatusNotice>}
      <ThemedText themeColor="textSecondary" style={styles.context}>
        {loggedDays < 3 ? 'A few gentle ideas to get you started.' : 'A few ideas based on your recent logs and everyday routines.'}
      </ThemedText>
      <View style={styles.list}>
        {suggestions.map((suggestion) => (
          <Pressable
            key={suggestion.id}
            accessibilityRole="button"
            accessibilityLabel={`${suggestion.title}. ${suggestion.description}`}
            onPress={() => setSelected(suggestion)}
            style={({ pressed }) => [card, styles.suggestion, pressed && styles.pressed]}>
            <View style={[styles.iconWrap, { backgroundColor: theme.tile }]}>
              <LifestyleGlyph name={suggestion.icon} size={23} />
            </View>
            <View style={styles.suggestionCopy}>
              <ThemedText style={styles.suggestionTitle}>{suggestion.title}</ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.description}>{suggestion.description}</ThemedText>
            </View>
            <LifestyleGlyph name="chevron" size={19} color={theme.textSecondary} />
          </Pressable>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.replace({ pathname: '/lifestyle', params: { trends: '1' } })}
        style={({ pressed }) => [styles.trendsButton, { borderColor: theme.accent }, pressed && styles.pressed]}>
        <LifestyleGlyph name="insights" size={20} />
        <ThemedText style={[Typography.button, { color: theme.accent }]}>View Habit Trends</ThemedText>
      </Pressable>
      {selected && (
        <Dialog title={selected.title} close={() => setSelected(null)}>
          <ThemedText themeColor="textSecondary">{selected.description}</ThemedText>
          <View style={styles.tips}>
            {selected.tips.map((tip, index) => (
              <View key={tip} style={styles.tipRow}>
                <ThemedText themeColor="accent" style={styles.bullet}>{index + 1}</ThemedText>
                <ThemedText style={styles.tip}>{tip}</ThemedText>
              </View>
            ))}
          </View>
          <ThemedText themeColor="textSecondary" style={Typography.compact}>
            These are general wellness ideas, not medical advice. Choose what feels right for you.
          </ThemedText>
        </Dialog>
      )}
    </LifestyleFrame>
  );
}

const styles = StyleSheet.create({
  context: { ...Typography.caption, textAlign: 'center' },
  list: { gap: 12 },
  suggestion: { borderRadius: 18, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconWrap: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  suggestionCopy: { flex: 1, gap: 5 },
  suggestionTitle: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  description: { ...Typography.compact, lineHeight: 18 },
  trendsButton: { minHeight: 50, borderWidth: 1, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 14 },
  pressed: { opacity: 0.72 },
  tips: { gap: 12 },
  tipRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  bullet: { width: 22, height: 22, borderRadius: 11, overflow: 'hidden', textAlign: 'center', textAlignVertical: 'center', backgroundColor: '#E4F8F5', fontWeight: '700' },
  tip: { flex: 1, lineHeight: 21 },
});
