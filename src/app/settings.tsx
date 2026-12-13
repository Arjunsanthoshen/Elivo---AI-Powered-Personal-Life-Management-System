import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useAppearance, useTheme } from '@/hooks/use-theme';

const choices = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const;

export default function SettingsScreen() {
  const theme = useTheme();
  const { preference, setPreference, storageError } = useAppearance();

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText accessibilityRole="header" style={Typography.heading}>Appearance</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Choose a theme or select System to follow your device.
        </ThemedText>
        <ThemedView
          type="card"
          accessibilityRole="radiogroup"
          accessibilityLabel="Appearance"
          style={[styles.card, { borderColor: theme.divider }]}>
          {choices.map(({ value, label }, index) => {
            const selected = preference === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: selected }}
                onPress={() => setPreference(value)}
                style={({ pressed }) => [
                  styles.row,
                  index > 0 && { borderTopWidth: 1, borderColor: theme.divider },
                  (selected || pressed) && { backgroundColor: theme.tile },
                ]}>
                <ThemedText themeColor={selected ? 'accent' : 'text'}>{label}</ThemedText>
                <View style={[styles.radio, { borderColor: selected ? theme.accent : theme.border }]}>
                  {selected && <ThemedView type="accent" style={styles.dot} />}
                </View>
              </Pressable>
            );
          })}
        </ThemedView>
        {storageError && (
          <ThemedText accessibilityRole="alert" themeColor="error" type="small">
            Couldn’t access local storage. Select your theme again to retry saving it.
          </ThemedText>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    padding: Spacing.three,
    paddingTop: Spacing.four,
    gap: Spacing.two,
  },
  card: { marginTop: Spacing.two, borderRadius: Controls.radius, borderWidth: 1, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.three,
    minHeight: 56,
  },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6 },
});
