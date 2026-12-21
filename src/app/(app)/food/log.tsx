import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import {
  formatDayLabel,
  formatTimeLabel,
  shiftIsoDate,
  type FoodLogEntry,
} from '@/components/food/data';
import { FoodIllustration } from '@/components/food/illustrations';
import { ProgressRing } from '@/components/food/progress-ring';
import { useFoodLog } from '@/components/food/store';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function FoodLogScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const {
    selectedDate,
    setSelectedDate,
    logs,
    dailyTotalCalories,
    loadingLogs,
    logsError,
    refreshLogs,
    dailyCalorieGoal,
    setDailyCalorieGoal,
    startNewCapture,
    startEditingLog,
    deleteLog,
  } = useFoodLog();

  const [goalOpen, setGoalOpen] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<FoodLogEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const progress = dailyCalorieGoal > 0 ? dailyTotalCalories / dailyCalorieGoal : 0;

  function openGoalEditor() {
    setGoalDraft(String(dailyCalorieGoal));
    setGoalOpen(true);
  }

  async function saveGoal() {
    const parsed = Number(goalDraft.trim());
    if (Number.isFinite(parsed) && parsed >= 500) {
      await setDailyCalorieGoal(parsed);
    }
    setGoalOpen(false);
  }

  function handleEditMeal(entry: FoodLogEntry) {
    startEditingLog(entry);
    router.push('/food/estimate');
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteLog(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete meal.');
    } finally {
      setDeleting(false);
    }
  }

  function handleAddMeal() {
    startNewCapture();
    router.push('/food');
  }

  const primaryGradient =
    Platform.OS === 'web'
      ? { backgroundImage: theme.buttonGradient }
      : { experimental_backgroundImage: theme.buttonGradient };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <View style={styles.pageWrap}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.page}>
            <AppHeader />

            <View style={styles.hero}>
              <FoodIllustration kind="calendar" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Food Log
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Track your meals and calories by day.
              </ThemedText>
            </View>

            <View style={[card, styles.dateBar]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous day"
                onPress={() => setSelectedDate(shiftIsoDate(selectedDate, -1))}
                style={({ pressed }) => [styles.dateArrow, pressed && styles.pressed]}>
                <Glyph ios="chevron.left" icon="chevron_left" size={20} color={theme.textSecondary} />
              </Pressable>

              <View style={styles.dateCenter}>
                <Glyph ios="calendar" icon="calendar_today" size={18} color={theme.accent} />
                <ThemedText style={styles.dateLabel}>{formatDayLabel(selectedDate)}</ThemedText>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next day"
                onPress={() => setSelectedDate(shiftIsoDate(selectedDate, 1))}
                style={({ pressed }) => [styles.dateArrow, pressed && styles.pressed]}>
                <Glyph ios="chevron.right" icon="chevron_right" size={20} color={theme.textSecondary} />
              </Pressable>
            </View>

            <View
              style={[
                styles.goalCard,
                { backgroundColor: theme.summary, borderColor: theme.divider },
              ]}>
              <ProgressRing progress={progress} />
              <View style={styles.goalText}>
                <ThemedText themeColor="textSecondary" style={Typography.caption}>
                  Daily Total
                </ThemedText>
                <ThemedText style={styles.goalTotal}>
                  {Math.round(dailyTotalCalories).toLocaleString('en-US')} kcal
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit daily calorie goal (${dailyCalorieGoal} kcal)`}
                  onPress={openGoalEditor}
                  style={({ pressed }) => [styles.goalSubRow, pressed && styles.pressed]}>
                  <ThemedText themeColor="textSecondary" style={Typography.caption}>
                    of {dailyCalorieGoal.toLocaleString('en-US')} kcal goal
                  </ThemedText>
                  <Glyph ios="pencil" icon="edit" size={14} color={theme.accent} />
                </Pressable>
              </View>
            </View>

            {loadingLogs ? (
              <View style={[card, styles.stateCard]}>
                <ActivityIndicator color={theme.accent} />
                <ThemedText themeColor="textSecondary" style={Typography.caption}>
                  Loading food logs...
                </ThemedText>
              </View>
            ) : logsError ? (
              <View style={[card, styles.stateCard]}>
                <ThemedText themeColor="error" style={Typography.body}>
                  {logsError}
                </ThemedText>
                <Button label="Retry" variant="outline" onPress={() => void refreshLogs()} />
              </View>
            ) : (
              <View style={styles.timeline}>
                {logs.map((meal, index) => {
                  const isFirst = index === 0;
                  const isLast = index === logs.length - 1;
                  const mealIcon =
                    meal.meal_type === 'Breakfast'
                      ? ({ ios: 'sun.max.fill', android: 'wb_sunny' } as const)
                      : ({ ios: 'fork.knife', android: 'restaurant' } as const);

                  return (
                    <View key={meal.id} style={styles.timelineRow}>
                      <View style={styles.rail}>
                        <View
                          style={[
                            styles.railLine,
                            { backgroundColor: isFirst ? 'transparent' : theme.accent + '45' },
                          ]}
                        />
                        <View
                          style={[
                            styles.node,
                            { backgroundColor: theme.accent, borderColor: theme.tile },
                          ]}
                        />
                        <View
                          style={[
                            styles.railLine,
                            { backgroundColor: isLast ? 'transparent' : theme.accent + '45' },
                          ]}
                        />
                      </View>

                      <View style={[card, styles.mealCard]}>
                        <View style={styles.mealTop}>
                          <View style={styles.mealTitleWrap}>
                            <Glyph
                              ios={mealIcon.ios}
                              icon={mealIcon.android}
                              size={18}
                              color={theme.accent}
                            />
                            <ThemedText style={styles.mealType}>{meal.meal_type}</ThemedText>
                            <ThemedText themeColor="textSecondary" style={Typography.compact}>
                              • {formatTimeLabel(meal.logged_at)}
                            </ThemedText>
                          </View>
                          <View style={styles.cardActions}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Edit ${meal.meal_type}`}
                              hitSlop={6}
                              onPress={() => handleEditMeal(meal)}
                              style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
                              <Glyph ios="pencil" icon="edit" size={16} color={theme.accent} />
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Delete ${meal.meal_type}`}
                              hitSlop={6}
                              onPress={() => {
                                setDeleteError(null);
                                setDeleteTarget(meal);
                              }}
                              style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
                              <Glyph ios="trash" icon="delete" size={16} color={theme.error} />
                            </Pressable>
                          </View>
                        </View>

                        <View style={styles.mealBottom}>
                          {meal.image_storage_path && meal.signed_url && (
                            <Image
                              source={{ uri: meal.signed_url }}
                              contentFit="cover"
                              style={styles.miniThumbImg}
                            />
                          )}
                          <ThemedText
                            themeColor="textSecondary"
                            numberOfLines={2}
                            style={styles.mealSummary}>
                            {meal.food_description}
                          </ThemedText>
                          <ThemedText style={styles.mealKcal}>
                            {Math.round(meal.effective_calories)} kcal
                          </ThemedText>
                        </View>
                      </View>
                    </View>
                  );
                })}

                {logs.length === 0 && (
                  <View style={[card, styles.stateCard]}>
                    <ThemedText themeColor="textSecondary" style={Typography.body}>
                      No meals logged for this day yet.
                    </ThemedText>
                  </View>
                )}
              </View>
            )}
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Pressable
            accessibilityRole="button"
            onPress={handleAddMeal}
            style={({ pressed }) => [
              styles.ctaButton,
              { backgroundColor: theme.button },
              primaryGradient,
              pressed && styles.pressed,
            ]}>
            <Glyph ios="plus.circle.fill" icon="add_circle" size={20} color={theme.onButton} />
            <Text style={[Typography.button, { color: theme.onButton }]}>+ Add Meal</Text>
          </Pressable>
        </View>
      </View>

      {goalOpen && (
        <Dialog title="Daily Calorie Goal" cancel="Cancel" close={() => setGoalOpen(false)}>
          <TextInput
            value={goalDraft}
            onChangeText={setGoalDraft}
            keyboardType="number-pad"
            placeholder="e.g. 1800"
            placeholderTextColor={theme.placeholder}
            autoFocus
            style={[
              styles.modalInput,
              {
                backgroundColor: theme.input,
                borderColor: theme.inputBorder,
                color: theme.text,
              },
            ]}
          />
          <Button label="Update Goal" onPress={() => void saveGoal()} />
        </Dialog>
      )}

      {deleteTarget && (
        <Dialog title="Delete Meal?" cancel="Cancel" close={() => setDeleteTarget(null)}>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            Remove {deleteTarget.meal_type} ({deleteTarget.food_description}) from{' '}
            {formatDayLabel(selectedDate)}?
          </ThemedText>
          {deleteError && (
            <ThemedText themeColor="error" style={Typography.caption}>
              {deleteError}
            </ThemedText>
          )}
          <Button
            label={deleting ? 'Deleting...' : 'Delete Meal'}
            onPress={() => void confirmDelete()}
            disabled={deleting}
          />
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
  dateBar: {
    minHeight: 48,
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateArrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  goalCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  goalText: {
    flex: 1,
    gap: 2,
  },
  goalTotal: {
    fontSize: 24,
    fontWeight: '800',
  },
  goalSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  timeline: {
    gap: 0,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.two,
  },
  rail: {
    width: 20,
    alignItems: 'center',
  },
  railLine: {
    flex: 1,
    width: 2,
  },
  node: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  mealCard: {
    flex: 1,
    padding: Spacing.three,
    marginVertical: 6,
    gap: Spacing.two,
  },
  mealTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  mealTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mealType: {
    fontSize: 16,
    fontWeight: '700',
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBtn: {
    padding: 4,
  },
  mealBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  miniThumbImg: {
    width: 32,
    height: 32,
    borderRadius: 8,
  },
  mealSummary: {
    flex: 1,
    fontSize: 14,
  },
  mealKcal: {
    fontSize: 15,
    fontWeight: '700',
  },
  stateCard: {
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  ctaButton: {
    minHeight: Controls.height,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: Spacing.four,
  },
  modalInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  pressed: {
    opacity: 0.78,
  },
});
