import { Image } from 'expo-image';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

type Item = { label: string; icon: number };
type Action = { onPress: () => void };

export function SummaryCard({ label, icon, value, onPress }: Item & Action & { value: string }) {
  const theme = useTheme();
  const surface = useCardStyle();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        surface, styles.center, styles.summary, { backgroundColor: theme.summary }, pressed && styles.pressed,
      ]}>
      <Image source={icon} style={styles.summaryIcon} />
      <ThemedText style={Typography.compact}>{label}</ThemedText>
      <ThemedText style={Typography.heading} adjustsFontSizeToFit numberOfLines={1}>{value}</ThemedText>
    </Pressable>
  );
}

export function ModuleIcon({
  icon,
  size,
}: {
  icon: number | 'bolt' | 'food' | 'lifestyle';
  size: number;
}) {
  if (icon === 'bolt') return <Glyph ios="bolt.fill" icon="bolt" size={size} />;
  if (icon === 'food') return <Glyph ios="fork.knife" icon="restaurant" size={size} />;
  if (icon === 'lifestyle') {
    return <Glyph ios="heart.text.square.fill" icon="self_improvement" size={size} />;
  }
  return <Image source={icon} style={{ width: size, height: size }} />;
}

export function ModuleCard({
  label,
  icon,
  onPress,
}: { label: string; icon: number | 'bolt' | 'food' | 'lifestyle' } & Action) {
  const surface = useCardStyle();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [surface, styles.center, styles.module, pressed && styles.pressed]}>
      <ModuleIcon icon={icon} size={32} />
      <ThemedText style={styles.label} adjustsFontSizeToFit numberOfLines={1}>{label}</ThemedText>
    </Pressable>
  );
}

export function SectionHeading({ title, action, onPress }: Action & { title: string; action: string }) {
  return (
    <View style={styles.heading}>
      <ThemedText accessibilityRole="header" style={Typography.button}>{title}</ThemedText>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress}>
        <ThemedText themeColor="accent" style={Typography.link}>{action}</ThemedText>
      </Pressable>
    </View>
  );
}

export function ActivityList({ children }: { children: ReactNode }) {
  const surface = useCardStyle();
  return <View style={surface}>{children}</View>;
}

export function ActivityRow({ label, icon, time, onPress, first }: Item & Action & { time: string; first: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.activity,
        !first && { borderTopWidth: 1, borderColor: theme.divider },
        pressed && styles.pressed,
      ]}>
      <View style={[styles.tile, { backgroundColor: theme.tile }]}>
        <Image source={icon} style={styles.activityIcon} />
      </View>
      <View style={styles.details}>
        <ThemedText style={styles.title}>{label}</ThemedText>
        <ThemedText themeColor="textSecondary" style={Typography.compact}>{time}</ThemedText>
      </View>
      <Image source={require('@/assets/images/dashboard/arrow.png')} tintColor={theme.icon} style={styles.arrow} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  summary: { minHeight: 102, gap: Spacing.one },
  summaryIcon: { width: 29, height: 29, marginBottom: 3 },
  module: { minHeight: 82, gap: Spacing.two },
  label: { ...Typography.compact, fontWeight: '600', textAlign: 'center', width: '100%', letterSpacing: -0.3 },
  pressed: { opacity: 0.65 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, minHeight: 38 },
  activity: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 10 },
  tile: { width: 46, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  activityIcon: { width: 24, height: 24 },
  details: { flex: 1 },
  title: { ...Typography.caption, fontWeight: '600' },
  arrow: { width: 16, height: 16, marginRight: 4 },
});
