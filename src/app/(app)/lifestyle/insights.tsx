import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { lifestyleInsights, type LifestyleInsight } from '@/components/lifestyle/data';
import { LifestyleIllustration } from '@/components/lifestyle/illustrations';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function LifestyleInsightsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const [selected, setSelected] = useState<LifestyleInsight | null>(null);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <View style={styles.pageWrap}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.page}>
            <AppHeader back />

            <View style={styles.hero}>
              <LifestyleIllustration kind="insights" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Lifestyle Insights
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Simple, supportive ideas to help you build healthy routines.
              </ThemedText>
            </View>

            <View style={styles.list}>
              {lifestyleInsights.map((insight) => (
                <Pressable
                  key={insight.id}
                  accessibilityRole="button"
                  accessibilityLabel={insight.title}
                  onPress={() => setSelected(insight)}
                  style={({ pressed }) => [card, styles.insightCard, pressed && styles.pressed]}>
                  <View style={[styles.iconBadge, { backgroundColor: theme.tile }]}>
                    <Glyph
                      ios={insight.icon.ios}
                      icon={insight.icon.android}
                      size={22}
                      color={theme.accent}
                    />
                  </View>
                  <View style={styles.insightBody}>
                    <ThemedText style={styles.insightTitle}>{insight.title}</ThemedText>
                    <ThemedText themeColor="textSecondary" style={Typography.caption}>
                      {insight.description}
                    </ThemedText>
                  </View>
                  <Glyph
                    ios="chevron.right"
                    icon="chevron_right"
                    size={18}
                    color={theme.textSecondary}
                  />
                </Pressable>
              ))}
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.dismissTo('/lifestyle')}
            style={({ pressed }) => [
              styles.outlineButton,
              { backgroundColor: theme.card, borderColor: theme.accent },
              pressed && styles.pressed,
            ]}>
            <Glyph ios="chart.bar.fill" icon="bar_chart" size={20} color={theme.accent} />
            <Text style={[Typography.button, { color: theme.accent }]}>View Habit Trends</Text>
          </Pressable>
        </View>
      </View>

      {selected && (
        <Dialog title={selected.title} cancel="Got it" close={() => setSelected(null)}>
          <View style={[styles.tipBox, { backgroundColor: theme.summary, borderColor: theme.divider }]}>
            <ThemedText style={Typography.caption}>{selected.tip}</ThemedText>
          </View>
        </Dialog>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  pageWrap: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  scroll: {
    flexGrow: 1,
  },
  page: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  title: {
    fontSize: 24,
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
  },
  list: {
    gap: Spacing.three,
  },
  insightCard: {
    padding: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  iconBadge: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insightBody: {
    flex: 1,
    gap: 4,
  },
  insightTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  outlineButton: {
    minHeight: Controls.height,
    borderRadius: 999,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: Spacing.four,
  },
  tipBox: {
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
  },
  pressed: {
    opacity: 0.78,
  },
});
