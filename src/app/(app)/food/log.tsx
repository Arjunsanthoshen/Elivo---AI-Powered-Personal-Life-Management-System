import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { DAILY_CALORIE_GOAL, foodDays, type LoggedMeal } from '@/components/food/data';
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
  const { dayIndex, setDayIndex, meals } = useFoodLog();
  const [selectedMeal, setSelectedMeal] = useState<LoggedMeal | null>(null);

  const activeDay = foodDays[dayIndex] ?? foodDays[1];
  const dayMeals = meals.filter((meal) => meal.dayKey === activeDay.key);
  const dailyTotal = dayMeals.reduce((sum, meal) => sum + meal.calories, 0);
  const progress = dailyTotal / DAILY_CALORIE_GOAL;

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
                disabled={dayIndex <= 0}
                onPress={() => setDayIndex(Math.max(0, dayIndex - 1))}
                style={({ pressed }) => [
                  styles.dateArrow,
                  dayIndex <= 0 && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                <Glyph ios="chevron.left" icon="chevron_left" size={20} color={theme.textSecondary} />
              </Pressable>

              <View style={styles.dateCenter}>
                <Glyph ios="calendar" icon="calendar_today" size={18} color={theme.accent} />
                <ThemedText style={styles.dateLabel}>{activeDay.label}</ThemedText>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next day"
                disabled={dayIndex >= foodDays.length - 1}
                onPress={() => setDayIndex(Math.min(foodDays.length - 1, dayIndex + 1))}
                style={({ pressed }) => [
                  styles.dateArrow,
                  dayIndex >= foodDays.length - 1 && styles.disabled,
                  pressed && styles.pressed,
                ]}>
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
                  {dailyTotal.toLocaleString('en-US')} kcal
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={Typography.caption}>
                  of {DAILY_CALORIE_GOAL.toLocaleString('en-US')} kcal goal
                </ThemedText>
              </View>
            </View>

            <View style={styles.timeline}>
              {dayMeals.map((meal, index) => {
                const isFirst = index === 0;
                const isLast = index === dayMeals.length - 1;
                const mealIcon =
                  meal.type === 'Breakfast'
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

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${meal.type}, ${meal.summary}, ${meal.calories} kcal`}
                      onPress={() => setSelectedMeal(meal)}
                      style={({ pressed }) => [card, styles.mealCard, pressed && styles.pressed]}>
                      <View style={styles.mealTop}>
                        <View style={styles.mealTitleWrap}>
                          <Glyph
                            ios={mealIcon.ios}
                            icon={mealIcon.android}
                            size={18}
                            color={theme.accent}
                          />
                          <ThemedText style={styles.mealType}>{meal.type}</ThemedText>
                        </View>
                        <ThemedText themeColor="textSecondary" style={Typography.caption}>
                          {meal.time}
                        </ThemedText>
                      </View>

                      <View style={styles.mealBottom}>
                        <ThemedText
                          themeColor="textSecondary"
                          numberOfLines={1}
                          style={styles.mealSummary}>
                          {meal.summary}
                        </ThemedText>
                        <View style={styles.mealRight}>
                          <ThemedText style={styles.mealKcal}>{meal.calories} kcal</ThemedText>
                          <Glyph
                            ios="chevron.right"
                            icon="chevron_right"
                            size={16}
                            color={theme.textSecondary}
                          />
                        </View>
                      </View>
                    </Pressable>
                  </View>
                );
              })}

              {dayMeals.length === 0 && (
                <View style={[card, styles.emptyCard]}>
                  <ThemedText themeColor="textSecondary" style={Typography.body}>
                    No meals logged for this day yet.
                  </ThemedText>
                </View>
              )}
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/food')}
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

      {selectedMeal && (
        <Dialog
          title={`${selectedMeal.type} • ${selectedMeal.time}`}
          cancel="Close"
          close={() => setSelectedMeal(null)}>
          <View style={[styles.detailBox, { backgroundColor: theme.summary, borderColor: theme.divider }]}>
            {selectedMeal.items.map((item) => (
              <View key={item.name} style={styles.detailRow}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.detailName}>{item.name}</ThemedText>
                  <ThemedText themeColor="textSecondary" style={Typography.compact}>
                    {item.portion}
                  </ThemedText>
                </View>
                <ThemedText style={styles.detailName}>{item.calories} kcal</ThemedText>
              </View>
            ))}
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
  },
  mealTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  mealType: {
    fontSize: 16,
    fontWeight: '700',
  },
  mealBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  mealSummary: {
    flex: 1,
    fontSize: 14,
  },
  mealRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  mealKcal: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptyCard: {
    padding: Spacing.four,
    alignItems: 'center',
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
  detailBox: {
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
    gap: Spacing.two,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  detailName: {
    fontSize: 14,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.78,
  },
});
