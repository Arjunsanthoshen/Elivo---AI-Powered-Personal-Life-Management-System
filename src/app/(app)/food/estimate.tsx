import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { itemCalories, type DetectedFood } from '@/components/food/data';
import { FoodIllustration } from '@/components/food/illustrations';
import { useFoodLog } from '@/components/food/store';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function MealEstimateScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { detectedFoods, setPortion, saveCurrentMeal } = useFoodLog();
  const [editingFood, setEditingFood] = useState<DetectedFood | null>(null);

  const totalCalories = detectedFoods.reduce((sum, item) => sum + itemCalories(item), 0);

  function handleSave() {
    saveCurrentMeal();
    router.replace('/food/log');
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <View style={styles.pageWrap}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.page}>
            <AppHeader back />

            <View style={styles.hero}>
              <FoodIllustration kind="bowl" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Meal Estimate
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Detected foods and estimated calories. You can adjust the portions below.
              </ThemedText>
            </View>

            <View style={[card, styles.foodsCard]}>
              {detectedFoods.map((item, index) => {
                const kcal = itemCalories(item);
                return (
                  <View
                    key={item.id}
                    style={[
                      styles.foodRow,
                      index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.divider },
                    ]}>
                    <View style={[styles.thumb, { backgroundColor: item.swatchColor }]}>
                      <Glyph
                        ios={item.icon.ios}
                        icon={item.icon.android}
                        size={20}
                        color={theme.accent}
                      />
                    </View>
                    <View style={styles.foodInfo}>
                      <ThemedText style={styles.foodName}>{item.name}</ThemedText>
                      <ThemedText themeColor="textSecondary" style={Typography.caption}>
                        {kcal} kcal
                      </ThemedText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Portion for ${item.name}: ${item.selectedPortion}`}
                      onPress={() => setEditingFood(item)}
                      style={({ pressed }) => [
                        styles.portionPill,
                        { backgroundColor: theme.tile, borderColor: theme.divider },
                        pressed && styles.pressed,
                      ]}>
                      <ThemedText style={styles.portionText}>{item.selectedPortion}</ThemedText>
                      <Glyph
                        ios="chevron.down"
                        icon="keyboard_arrow_down"
                        size={16}
                        color={theme.textSecondary}
                      />
                    </Pressable>
                  </View>
                );
              })}
            </View>

            <View
              style={[
                styles.totalCard,
                { backgroundColor: theme.summary, borderColor: theme.divider },
              ]}>
              <View style={[styles.flameBadge, { backgroundColor: theme.tile }]}>
                <Glyph ios="flame.fill" icon="local_fire_department" size={22} color={theme.accent} />
              </View>
              <View style={styles.totalMeta}>
                <ThemedText style={styles.totalLabel}>Estimated Total</ThemedText>
                <ThemedText themeColor="textSecondary" style={Typography.compact}>
                  This is an estimate based on standard nutrition data.
                </ThemedText>
              </View>
              <View style={[styles.verticalDivider, { backgroundColor: theme.divider }]} />
              <ThemedText style={styles.totalValue}>{totalCalories} kcal</ThemedText>
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Button label="Save Meal" onPress={handleSave} />
        </View>
      </View>

      <Modal
        transparent
        visible={Boolean(editingFood)}
        animationType="fade"
        onRequestClose={() => setEditingFood(null)}>
        <Pressable
          style={[styles.scrim, { backgroundColor: theme.scrim }]}
          onPress={() => setEditingFood(null)}>
          {editingFood && (
            <View style={[styles.sheet, { backgroundColor: theme.card }]}>
              <ThemedText style={Typography.heading}>Portion • {editingFood.name}</ThemedText>
              {editingFood.portions.map((option) => {
                const active = option.label === editingFood.selectedPortion;
                const kcal = Math.round(editingFood.baseCalories * option.multiplier);
                return (
                  <Pressable
                    key={option.label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => {
                      setPortion(editingFood.id, option.label);
                      setEditingFood(null);
                    }}
                    style={[styles.optionRow, { borderColor: theme.divider }]}>
                    <View style={styles.optionLeft}>
                      <ThemedText style={styles.foodName}>{option.label}</ThemedText>
                      <ThemedText themeColor="textSecondary" style={Typography.caption}>
                        {kcal} kcal
                      </ThemedText>
                    </View>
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
  foodsCard: {
    paddingHorizontal: Spacing.three,
  },
  foodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foodInfo: {
    flex: 1,
    gap: 2,
  },
  foodName: {
    fontSize: 15,
    fontWeight: '700',
  },
  portionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  portionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  totalCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  flameBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalMeta: {
    flex: 1,
    gap: 2,
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  verticalDivider: {
    width: 1,
    height: 36,
    marginHorizontal: 4,
  },
  totalValue: {
    fontSize: 18,
    fontWeight: '800',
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
  optionLeft: {
    flex: 1,
    gap: 2,
  },
  pressed: {
    opacity: 0.78,
  },
});
