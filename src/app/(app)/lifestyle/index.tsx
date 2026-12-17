import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { avatars } from '@/constants/dashboard';
import { Typography } from '@/constants/theme';
import { usePreferences } from '@/components/dashboard/preferences';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useLifestyle } from '@/components/lifestyle/store';
import { localDateKey } from '@/components/lifestyle/data';
import { LifestyleFrame, LifestyleGlyph, SectionTitle, StatusNotice, TodaySnapshot, WeeklyHabitChart } from '@/components/lifestyle/ui';

export default function LifestyleOverviewScreen() {
  const theme = useTheme();
  const { prefs } = usePreferences();
  const { records, ready, storageError } = useLifestyle();
  const { trends } = useLocalSearchParams<{ trends?: string }>();
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const [trendY, setTrendY] = useState<number | null>(null);
  const [today, setToday] = useState(localDateKey());
  const [hour, setHour] = useState(() => new Date().getHours());
  const landedOnTrends = useRef(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setToday(localDateKey());
      setHour(new Date().getHours());
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (trends !== '1' || trendY === null || landedOnTrends.current) return;
    landedOnTrends.current = true;
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: Math.max(trendY - 12, 0), animated: true }));
  }, [trendY, trends]);

  const greeting = hour < 12 ? 'Good Morning!' : hour < 17 ? 'Good Afternoon!' : 'Good Evening!';
  const record = records.find((item) => item.date === today);
  return (
    <LifestyleFrame scrollRef={(instance) => { scrollRef.current = instance; }}>
      <View style={styles.welcome}>
        <Image source={require('@/assets/images/dashboard/leaves.png')} contentFit="contain" style={styles.leaves} />
        <Pressable accessibilityRole="button" accessibilityLabel="My Account" onPress={() => router.push('/account')}>
          <Image source={avatars[prefs.avatar]} style={[styles.avatar, { backgroundColor: theme.tile }]} />
        </Pressable>
        <View style={styles.welcomeCopy}>
          <ThemedText accessibilityRole="header" style={[Typography.heading, styles.greeting]}>{greeting}</ThemedText>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>Here&apos;s your lifestyle snapshot for today.</ThemedText>
        </View>
      </View>

      {!ready && <StatusNotice>Loading your saved habits…</StatusNotice>}
      {storageError && <StatusNotice error>Your habit data could not be loaded or saved on this device. You can continue for this session.</StatusNotice>}

      <View style={styles.section}>
        <SectionTitle title="Today’s Snapshot" />
        <TodaySnapshot record={record} />
        {!record && <ThemedText themeColor="textSecondary" style={styles.helper}>Your saved daily values will appear here.</ThemedText>}
      </View>

      <View style={styles.section} onLayout={(event) => setTrendY(event.nativeEvent.layout.y)}>
        <SectionTitle title="Weekly Habit Chart" action="Last 7 Days" />
        <WeeklyHabitChart records={records} />
      </View>

      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={() => router.push('/lifestyle/log')} style={({ pressed }) => [styles.action, { backgroundColor: theme.button }, pressed && styles.pressed]}>
          <LifestyleGlyph name="checklist" size={20} color={theme.onButton} />
          <ThemedText style={[Typography.button, { color: theme.onButton }]}>Log Today&apos;s Habits</ThemedText>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push('/lifestyle/insights')} style={({ pressed }) => [styles.action, styles.secondaryAction, { borderColor: theme.accent, backgroundColor: theme.tile }, pressed && styles.pressed]}>
          <LifestyleGlyph name="bulb" size={20} />
          <ThemedText style={[Typography.button, { color: theme.accent }]}>Lifestyle Insights</ThemedText>
        </Pressable>
      </View>
    </LifestyleFrame>
  );
}

const styles = StyleSheet.create({
  welcome: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 90, paddingHorizontal: 3 },
  avatar: { width: 58, height: 58, borderRadius: 29 },
  welcomeCopy: { flex: 1, gap: 4 },
  greeting: { fontSize: 20 },
  leaves: { position: 'absolute', right: -8, bottom: -9, width: 82, height: 82, opacity: 0.7 },
  section: { gap: 10 },
  helper: { ...Typography.compact, marginTop: -3, textAlign: 'center' },
  actions: { gap: 10, paddingTop: 1 },
  action: { minHeight: 50, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 16 },
  secondaryAction: { borderWidth: 1 },
  pressed: { opacity: 0.72 },
});
