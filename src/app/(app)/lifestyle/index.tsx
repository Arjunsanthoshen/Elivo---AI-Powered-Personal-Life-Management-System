import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Glyph } from '@/components/dashboard/controls';
import { usePreferences } from '@/components/dashboard/preferences';
import {
  formatSnapshotValue,
  habitConfigs,
  WEEK_DAYS,
} from '@/components/lifestyle/data';
import { useLifestyle } from '@/components/lifestyle/store';
import { ThemedText } from '@/components/themed-text';
import { avatars } from '@/constants/dashboard';
import { MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const snapshotKeys = ['sleep', 'steps', 'water'] as const;

export default function LifestyleOverviewScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { prefs } = usePreferences();
  const { habits, weeklyBars } = useLifestyle();

  function openLogHabits() {
    router.push('/lifestyle/log');
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.page}>
          <AppHeader />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Good Morning! Open Log Today's Habits"
            onPress={openLogHabits}
            style={({ pressed }) => [styles.greetingRow, pressed && styles.pressed]}>
            <Image
              source={avatars[prefs.avatar]}
              style={[styles.avatar, { backgroundColor: theme.tile }]}
            />
            <View style={styles.greetingText}>
              <ThemedText accessibilityRole="header" style={styles.greetingTitle}>
                Good Morning!
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={Typography.caption}>
                Here&apos;s your lifestyle snapshot for today.
              </ThemedText>
            </View>
            <Image
              source={require('@/assets/images/dashboard/leaves.png')}
              contentFit="contain"
              style={styles.leaves}
            />
          </Pressable>

          <View style={styles.snapshotRow}>
            {snapshotKeys.map((key) => {
              const config = habitConfigs.find((item) => item.key === key)!;
              const value = formatSnapshotValue(key, habits[key]);
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={`${config.title}: ${value}. Tap to log habits.`}
                  onPress={openLogHabits}
                  style={({ pressed }) => [
                    card,
                    styles.snapshotCard,
                    pressed && styles.pressed,
                  ]}>
                  <View style={[styles.snapshotIcon, { backgroundColor: theme.tile }]}>
                    <Glyph
                      ios={config.icon.ios}
                      icon={config.icon.android}
                      size={20}
                      color={theme.accent}
                    />
                  </View>
                  <ThemedText themeColor="textSecondary" style={Typography.compact}>
                    {config.title}
                  </ThemedText>
                  <ThemedText style={styles.snapshotValue} adjustsFontSizeToFit numberOfLines={1}>
                    {value}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <View style={[card, styles.chartCard]}>
            <View style={styles.chartHeader}>
              <ThemedText style={Typography.heading}>Weekly Habit Chart</ThemedText>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => router.push('/lifestyle/insights')}>
                <ThemedText themeColor="accent" style={Typography.link}>
                  Last 7 Days
                </ThemedText>
              </Pressable>
            </View>

            <View style={styles.chartRows}>
              {snapshotKeys.map((key, rowIdx) => {
                const config = habitConfigs.find((item) => item.key === key)!;
                const bars = weeklyBars[key];
                return (
                  <View
                    key={key}
                    style={[
                      styles.chartRow,
                      rowIdx > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderColor: theme.divider,
                      },
                    ]}>
                    <View style={styles.rowLabel}>
                      <View style={[styles.rowIcon, { backgroundColor: theme.tile }]}>
                        <Glyph
                          ios={config.icon.ios}
                          icon={config.icon.android}
                          size={15}
                          color={theme.accent}
                        />
                      </View>
                      <ThemedText style={styles.rowTitle}>{config.title}</ThemedText>
                    </View>

                    <View style={styles.barsGroup}>
                      {bars.map((ratio, idx) => (
                        <View key={WEEK_DAYS[idx]} style={styles.barSlot}>
                          <View
                            style={[
                              styles.bar,
                              {
                                height: Math.max(8, Math.round(ratio * 34)),
                                backgroundColor: idx % 2 === 0 ? theme.accent : '#2DD4BF',
                              },
                            ]}
                          />
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.dayLabelRow}>
              <View style={styles.rowLabelSpacer} />
              <View style={styles.barsGroup}>
                {WEEK_DAYS.map((day) => (
                  <ThemedText key={day} themeColor="textSecondary" style={styles.dayLabel}>
                    {day}
                  </ThemedText>
                ))}
              </View>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={openLogHabits}
            style={({ pressed }) => [
              styles.promptBanner,
              { backgroundColor: theme.summary, borderColor: theme.divider },
              pressed && styles.pressed,
            ]}>
            <View style={[styles.promptIcon, { backgroundColor: theme.tile }]}>
              <Glyph ios="checklist" icon="checklist" size={20} color={theme.accent} />
            </View>
            <View style={styles.promptText}>
              <ThemedText style={styles.promptTitle}>Log Today&apos;s Habits</ThemedText>
              <ThemedText themeColor="textSecondary" style={Typography.compact}>
                Update sleep, steps, water, and exercise duration.
              </ThemedText>
            </View>
            <Glyph ios="chevron.right" icon="chevron_right" size={18} color={theme.accent} />
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
  },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.three,
    gap: Spacing.three,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 4,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  greetingText: {
    flex: 1,
    gap: 2,
  },
  greetingTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  leaves: {
    width: 58,
    height: 52,
  },
  snapshotRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  snapshotCard: {
    flex: 1,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
    gap: 6,
  },
  snapshotIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  snapshotValue: {
    fontSize: 17,
    fontWeight: '800',
  },
  chartCard: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  chartRows: {
    marginTop: 4,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingVertical: Spacing.two,
    gap: Spacing.two,
  },
  rowLabel: {
    width: 84,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowLabelSpacer: {
    width: 84,
  },
  rowIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  barsGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 4,
  },
  barSlot: {
    flex: 1,
    height: 36,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  bar: {
    width: 10,
    borderRadius: 5,
  },
  dayLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingTop: 2,
  },
  dayLabel: {
    flex: 1,
    fontSize: 11,
    textAlign: 'center',
  },
  promptBanner: {
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  promptIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptText: {
    flex: 1,
    gap: 2,
  },
  promptTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
