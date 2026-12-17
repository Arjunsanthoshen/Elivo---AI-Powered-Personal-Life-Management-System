import { Image } from 'expo-image';
import { useState, type ComponentRef, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

import { formatSleep, formatWater, lastSevenDays, type DailyHabitRecord } from './data';

export type LifestyleIcon = 'bed' | 'water' | 'walk' | 'exercise' | 'insights' | 'checklist' | 'bulb' | 'chevron';

const glyphs: Record<LifestyleIcon, { ios: Parameters<typeof Glyph>[0]['ios']; android: Parameters<typeof Glyph>[0]['icon'] }> = {
  bed: { ios: 'bed.double.fill', android: 'bedtime' },
  water: { ios: 'drop.fill', android: 'water_drop' },
  walk: { ios: 'figure.walk', android: 'directions_walk' },
  exercise: { ios: 'dumbbell.fill', android: 'fitness_center' },
  insights: { ios: 'chart.bar.fill', android: 'insights' },
  checklist: { ios: 'checklist', android: 'checklist' },
  bulb: { ios: 'lightbulb.fill', android: 'lightbulb' },
  chevron: { ios: 'chevron.right', android: 'chevron_right' },
};

export function LifestyleGlyph({ name, size = 24, color }: { name: LifestyleIcon; size?: number; color?: string }) {
  const glyph = glyphs[name];
  return <Glyph ios={glyph.ios} icon={glyph.android} size={size} color={color} />;
}

export function LifestyleFrame({
  children,
  back = false,
  scrollRef,
}: {
  children: ReactNode;
  back?: boolean;
  scrollRef?: (instance: ComponentRef<typeof ScrollView> | null) => void;
}) {
  const theme = useTheme();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.fill, { backgroundColor: theme.background }]}>
      <AppHeader back={back} />
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function IntroArt({ icon }: { icon: LifestyleIcon }) {
  const theme = useTheme();
  return (
    <View style={styles.artWrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={require('@/assets/images/dashboard/leaves.png')} contentFit="contain" style={styles.leafLeft} />
      <View style={[styles.artCircle, { backgroundColor: theme.tile }]}>
        <LifestyleGlyph name={icon} size={43} color={theme.accent} />
      </View>
      <Image source={require('@/assets/images/dashboard/leaves.png')} contentFit="contain" style={styles.leafRight} />
    </View>
  );
}

export function PageIntro({ title, description, icon }: { title: string; description: string; icon: LifestyleIcon }) {
  return (
    <View style={styles.intro}>
      <IntroArt icon={icon} />
      <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.pageTitle]}>{title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.pageDescription}>{description}</ThemedText>
    </View>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.sectionTitle}>
      <ThemedText accessibilityRole="header" style={Typography.heading}>{title}</ThemedText>
      {action && <ThemedText style={[Typography.compact, { color: theme.accent, fontWeight: '700' }]}>{action}</ThemedText>}
    </View>
  );
}

export function StatusNotice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: error ? theme.error + '12' : theme.tile }]}>
      <ThemedText style={[Typography.caption, { color: error ? theme.error : theme.textSecondary }]}>{children}</ThemedText>
    </View>
  );
}

type SnapshotItem = { label: string; value: string | null; icon: LifestyleIcon };

export function TodaySnapshot({ record }: { record?: DailyHabitRecord }) {
  const theme = useTheme();
  const items: SnapshotItem[] = [
    { label: 'Sleep', value: record?.sleepMinutes === null || record?.sleepMinutes === undefined ? null : formatSleep(record.sleepMinutes), icon: 'bed' },
    { label: 'Steps', value: record?.steps === null || record?.steps === undefined ? null : record.steps.toLocaleString(), icon: 'walk' },
    { label: 'Water', value: record?.waterMillilitres === null || record?.waterMillilitres === undefined ? null : formatWater(record.waterMillilitres), icon: 'water' },
  ];
  return (
    <View style={styles.snapshotRow}>
      {items.map((item) => (
        <View key={item.label} style={[styles.snapshotCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <LifestyleGlyph name={item.icon} size={23} />
          <ThemedText themeColor="textSecondary" style={styles.snapshotLabel}>{item.label}</ThemedText>
          <ThemedText style={styles.snapshotValue} numberOfLines={1} adjustsFontSizeToFit>{item.value ?? 'Not logged'}</ThemedText>
        </View>
      ))}
    </View>
  );
}

const chartHabits: { key: 'sleepMinutes' | 'steps' | 'waterMillilitres'; label: string; icon: LifestyleIcon; format: (value: number) => string }[] = [
  { key: 'sleepMinutes', label: 'Sleep', icon: 'bed', format: formatSleep },
  { key: 'steps', label: 'Steps', icon: 'walk', format: (value) => value.toLocaleString() },
  { key: 'waterMillilitres', label: 'Water', icon: 'water', format: formatWater },
];

export function WeeklyHabitChart({ records }: { records: DailyHabitRecord[] }) {
  const theme = useTheme();
  const card = useCardStyle();
  const days = lastSevenDays();
  const byDate = new Map(records.map((record) => [record.date, record]));
  const available = records.filter((record) => days.some((day) => day.key === record.date));
  const [selected, setSelected] = useState<{ date: string; label: string; value: string } | null>(null);
  const hasHistory = available.some((record) => record.sleepMinutes !== null || record.steps !== null || record.waterMillilitres !== null);

  return (
    <View style={[card, styles.chartCard]}>
      {hasHistory ? chartHabits.map((habit) => {
        const values = days.map((day) => byDate.get(day.key)?.[habit.key] ?? null);
        const max = Math.max(...values.filter((value): value is number => value !== null), 0);
        return (
          <View key={habit.key} style={styles.chartRow}>
            <View style={styles.chartName}>
              <LifestyleGlyph name={habit.icon} size={18} />
              <ThemedText style={styles.chartNameText}>{habit.label}</ThemedText>
            </View>
            <View style={styles.barsRow}>
              {days.map((day, index) => {
                const value = values[index];
                const ratio = value === null ? 0 : max > 0 ? value / max : 0;
                const formatted = value === null ? 'Not logged' : habit.format(value);
                return (
                  <Pressable
                    key={day.key}
                    accessibilityRole="button"
                    accessibilityLabel={`${day.key}, ${habit.label}: ${formatted}`}
                    accessibilityState={{ selected: selected?.date === day.key && selected.label === habit.label }}
                    onPress={() => value !== null && setSelected({ date: day.key, label: habit.label, value: formatted })}
                    style={styles.barColumn}>
                    <View style={[styles.barTrack, { backgroundColor: theme.tile }]}>
                      {value !== null && <View style={[styles.barFill, { height: `${Math.max(value === 0 ? 8 : ratio * 100, 8)}%`, backgroundColor: theme.accent }]} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      }) : (
        <View style={styles.chartEmpty}>
          <LifestyleGlyph name="insights" size={28} />
          <ThemedText themeColor="textSecondary" style={styles.emptyText}>Your habit history will appear here after you log a day.</ThemedText>
        </View>
      )}
      {hasHistory && (
        <>
          <View style={styles.chartRow}>
            <View style={styles.chartName} />
            <View style={styles.barsRow}>
              {days.map((day) => <ThemedText key={day.key} themeColor="textSecondary" style={styles.dayLabel}>{day.label}</ThemedText>)}
            </View>
          </View>
          {selected && <ThemedText accessibilityLiveRegion="polite" style={[Typography.compact, { color: theme.accent, textAlign: 'center' }]}>{selected.label} • {selected.date} • {selected.value}</ThemedText>}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, alignSelf: 'center', width: '100%', maxWidth: 560, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28, gap: 18 },
  artWrap: { width: 186, height: 104, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  artCircle: { width: 78, height: 78, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  leafLeft: { position: 'absolute', left: 0, bottom: 0, width: 66, height: 66, transform: [{ scaleX: -1 }] },
  leafRight: { position: 'absolute', right: 0, bottom: 0, width: 66, height: 66 },
  intro: { alignItems: 'center', gap: 5, paddingBottom: 2 },
  pageTitle: { fontSize: 24, lineHeight: 30, textAlign: 'center' },
  pageDescription: { ...Typography.caption, textAlign: 'center', maxWidth: 370 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  notice: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  snapshotRow: { flexDirection: 'row', gap: 8 },
  snapshotCard: { flex: 1, minWidth: 0, minHeight: 102, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 7, paddingVertical: 11, alignItems: 'center', justifyContent: 'center', gap: 4 },
  snapshotLabel: { fontSize: 12 },
  snapshotValue: { ...Typography.compact, fontSize: 13, fontWeight: '700', textAlign: 'center', maxWidth: '100%' },
  chartCard: { padding: 14, gap: 14, borderRadius: 18 },
  chartRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  chartName: { width: 58, flexDirection: 'row', alignItems: 'center', gap: 4 },
  chartNameText: { fontSize: 11, fontWeight: '600' },
  barsRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 4 },
  barColumn: { flex: 1, minWidth: 0, height: 45, justifyContent: 'flex-end', alignItems: 'center' },
  barTrack: { width: '72%', maxWidth: 19, height: '100%', borderRadius: 7, justifyContent: 'flex-end', overflow: 'hidden' },
  barFill: { width: '100%', borderRadius: 7 },
  dayLabel: { flex: 1, minWidth: 0, textAlign: 'center', fontSize: 9 },
  chartEmpty: { minHeight: 94, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18 },
  emptyText: { ...Typography.caption, textAlign: 'center' },
});
