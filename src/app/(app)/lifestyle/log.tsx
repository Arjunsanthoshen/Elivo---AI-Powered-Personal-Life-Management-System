import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { habitConfigs, type HabitConfig } from '@/components/lifestyle/data';
import { LifestyleIllustration } from '@/components/lifestyle/illustrations';
import { useLifestyle, type HabitValues } from '@/components/lifestyle/store';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function LogHabitsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { habits, saveHabits } = useLifestyle();
  const [draft, setDraft] = useState<HabitValues>(habits);
  const [editing, setEditing] = useState<HabitConfig | null>(null);

  function handleSave() {
    saveHabits(draft);
    router.push('/lifestyle/insights');
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <View style={styles.pageWrap}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.page}>
            <AppHeader back />

            <View style={styles.hero}>
              <LifestyleIllustration kind="clipboard" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Log Today&apos;s Habits
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Update your daily progress. You can edit any value before saving.
              </ThemedText>
            </View>

            <View style={styles.formList}>
              {habitConfigs.map((config) => (
                <View key={config.key} style={[card, styles.habitRow]}>
                  <View style={[styles.iconBadge, { backgroundColor: theme.tile }]}>
                    <Glyph
                      ios={config.icon.ios}
                      icon={config.icon.android}
                      size={20}
                      color={theme.accent}
                    />
                  </View>
                  <View style={styles.habitInfo}>
                    <ThemedText style={styles.habitTitle}>{config.title}</ThemedText>
                    {config.subtitle && (
                      <ThemedText themeColor="textSecondary" style={Typography.compact}>
                        {config.subtitle}
                      </ThemedText>
                    )}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${config.title}: ${draft[config.key]}`}
                    onPress={() => setEditing(config)}
                    style={({ pressed }) => [
                      styles.selectPill,
                      { backgroundColor: theme.tile, borderColor: theme.divider },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText style={styles.selectText}>{draft[config.key]}</ThemedText>
                    <Glyph
                      ios="chevron.down"
                      icon="keyboard_arrow_down"
                      size={16}
                      color={theme.textSecondary}
                    />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Button label="Save Habits" onPress={handleSave} />
        </View>
      </View>

      <Modal
        transparent
        visible={Boolean(editing)}
        animationType="fade"
        onRequestClose={() => setEditing(null)}>
        <Pressable
          style={[styles.scrim, { backgroundColor: theme.scrim }]}
          onPress={() => setEditing(null)}>
          {editing && (
            <View style={[styles.sheet, { backgroundColor: theme.card }]}>
              <ThemedText style={Typography.heading}>Select {editing.title}</ThemedText>
              {editing.options.map((option) => {
                const active = option.label === draft[editing.key];
                return (
                  <Pressable
                    key={option.label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => {
                      setDraft((prev) => ({ ...prev, [editing.key]: option.label }));
                      setEditing(null);
                    }}
                    style={[styles.optionRow, { borderColor: theme.divider }]}>
                    <ThemedText style={styles.habitTitle}>{option.label}</ThemedText>
                    <Glyph
                      ios={active ? 'checkmark.circle.fill' : 'circle'}
                      icon={active ? 'radio_button_checked' : 'radio_button_unchecked'}
                      size={20}
                      color={active ? theme.accent : theme.textSecondary}
                    />
                  </Pressable>
                );
              })}
            </View>
          )}
        </Pressable>
      </Modal>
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
  formList: {
    gap: Spacing.two,
  },
  habitRow: {
    padding: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  habitInfo: {
    flex: 1,
    gap: 2,
  },
  habitTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  selectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  selectText: {
    fontSize: 14,
    fontWeight: '700',
  },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  scrim: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  sheet: {
    borderRadius: 20,
    padding: Spacing.three,
    gap: Spacing.two,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pressed: {
    opacity: 0.78,
  },
});
