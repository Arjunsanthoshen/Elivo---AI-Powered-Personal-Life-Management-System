import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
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
import { PORTION_MULTIPLIERS, type AnalyzedFoodItem } from '@/components/food/data';
import { FoodIllustration } from '@/components/food/illustrations';
import { useFoodLog } from '@/components/food/store';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function MealEstimateScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const {
    draftEstimate,
    correctedCalories,
    renameFoodItem,
    setItemMultiplier,
    setManualCorrectedCalories,
    saveMeal,
    saving,
    saveError,
  } = useFoodLog();

  const [portionFood, setPortionFood] = useState<AnalyzedFoodItem | null>(null);
  const [renamingFood, setRenamingFood] = useState<AnalyzedFoodItem | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideDraft, setOverrideDraft] = useState('');

  function openRename(food: AnalyzedFoodItem) {
    setRenamingFood(food);
    setNameDraft(food.name);
  }

  function applyRename() {
    if (renamingFood && nameDraft.trim()) {
      renameFoodItem(renamingFood.id, nameDraft);
    }
    setRenamingFood(null);
  }

  function openOverride() {
    setOverrideDraft(String(correctedCalories));
    setOverrideOpen(true);
  }

  function applyOverride() {
    const parsed = Number(overrideDraft.trim());
    if (Number.isFinite(parsed) && parsed >= 0) {
      setManualCorrectedCalories(Math.round(parsed));
    }
    setOverrideOpen(false);
  }

  async function handleSave() {
    if (saving) return;
    const ok = await saveMeal();
    if (ok) {
      router.replace('/food/log');
    }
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
            <AppHeader back />

            <View style={styles.hero}>
              <FoodIllustration kind="bowl" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Meal Estimate
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Verify foods, portions, and calories. Tap items to edit.
              </ThemedText>
            </View>

            {!draftEstimate ? (
              <View style={[card, styles.emptyCard]}>
                <ThemedText themeColor="textSecondary" style={Typography.body}>
                  No meal analysis loaded yet.
                </ThemedText>
                <Button label="Capture a Meal" variant="outline" onPress={() => router.replace('/food')} />
              </View>
            ) : (
              <>
                <View style={[card, styles.foodsCard]}>
                  {draftEstimate.items.map((item, index) => (
                    <View
                      key={item.id}
                      style={[
                        styles.foodRow,
                        index > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderColor: theme.divider,
                        },
                      ]}>
                      <View style={[styles.thumb, { backgroundColor: theme.tile }]}>
                        <Glyph ios="fork.knife" icon="restaurant" size={18} color={theme.accent} />
                      </View>
                      <View style={styles.foodInfo}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Edit name for ${item.name}`}
                          onPress={() => openRename(item)}
                          style={({ pressed }) => [styles.nameRow, pressed && styles.pressed]}>
                          <ThemedText numberOfLines={1} style={styles.foodName}>
                            {item.name}
                          </ThemedText>
                          <Glyph ios="pencil" icon="edit" size={14} color={theme.accent} />
                        </Pressable>
                        <ThemedText themeColor="textSecondary" style={Typography.caption}>
                          {item.estimated_calories} kcal
                        </ThemedText>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Portion for ${item.name}: ${item.portion_description}`}
                        onPress={() => setPortionFood(item)}
                        style={({ pressed }) => [
                          styles.portionPill,
                          { backgroundColor: theme.tile, borderColor: theme.divider },
                          pressed && styles.pressed,
                        ]}>
                        <ThemedText numberOfLines={1} style={styles.portionText}>
                          {item.portion_description}
                        </ThemedText>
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

                <View
                  style={[
                    styles.totalsCard,
                    { backgroundColor: theme.summary, borderColor: theme.divider },
                  ]}>
                  <View style={styles.totalRow}>
                    <View style={styles.totalLeft}>
                      <ThemedText style={styles.totalTitle}>Estimated Total</ThemedText>
                      <ThemedText themeColor="textSecondary" style={Typography.compact}>
                        AI detected
                      </ThemedText>
                    </View>
                    <ThemedText themeColor="textSecondary" style={styles.estimatedValue}>
                      {draftEstimate.estimated_total_calories} kcal
                    </ThemedText>
                  </View>

                  <View style={[styles.horizontalDivider, { backgroundColor: theme.divider }]} />

                  <View style={styles.totalRow}>
                    <View style={styles.totalLeft}>
                      <ThemedText style={styles.totalTitle}>Corrected Total</ThemedText>
                      <ThemedText themeColor="textSecondary" style={Typography.compact}>
                        User can override directly
                      </ThemedText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Override corrected total ${correctedCalories} kcal`}
                      onPress={openOverride}
                      style={({ pressed }) => [styles.overrideBtn, pressed && styles.pressed]}>
                      <ThemedText style={styles.correctedValue}>{correctedCalories} kcal</ThemedText>
                      <View style={[styles.editBadge, { backgroundColor: theme.tile }]}>
                        <Glyph ios="pencil" icon="edit" size={14} color={theme.accent} />
                      </View>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.disclaimerRow}>
                  <Glyph
                    ios="exclamationmark.triangle.fill"
                    icon="warning"
                    size={15}
                    color={theme.warning}
                  />
                  <ThemedText themeColor="textSecondary" style={styles.disclaimerText}>
                    Estimated from standard nutrition data. You can override values.
                  </ThemedText>
                </View>

                {saveError && (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: theme.error + '12', borderColor: theme.error + '45' },
                    ]}>
                    <ThemedText themeColor="error" style={Typography.caption}>
                      {saveError}
                    </ThemedText>
                  </View>
                )}
              </>
            )}
          </View>
        </ScrollView>

        {draftEstimate && (
          <View style={[styles.footer, { backgroundColor: theme.background }]}>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void handleSave()}
              style={({ pressed }) => [
                styles.ctaButton,
                { backgroundColor: theme.button },
                primaryGradient,
                (saving || pressed) && styles.pressed,
              ]}>
              {saving && <ActivityIndicator size="small" color={theme.onButton} />}
              <Text style={[Typography.button, { color: theme.onButton }]}>
                {saving ? 'Saving Meal...' : 'Save Meal'}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      <Modal
        transparent
        visible={Boolean(portionFood)}
        animationType="fade"
        onRequestClose={() => setPortionFood(null)}>
        <Pressable
          style={[styles.scrim, { backgroundColor: theme.scrim }]}
          onPress={() => setPortionFood(null)}>
          {portionFood && (
            <View style={[styles.sheet, { backgroundColor: theme.card }]}>
              <ThemedText style={Typography.heading}>Portion • {portionFood.name}</ThemedText>
              {PORTION_MULTIPLIERS.map((option) => {
                const active = option.multiplier === portionFood.multiplier;
                const kcal = Math.round(portionFood.base_calories * option.multiplier);
                return (
                  <Pressable
                    key={option.label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => {
                      setItemMultiplier(portionFood.id, option.multiplier, option.label);
                      setPortionFood(null);
                    }}
                    style={[styles.optionRow, { borderColor: theme.divider }]}>
                    <View style={styles.optionLeft}>
                      <ThemedText style={styles.foodName}>
                        {option.multiplier === 1
                          ? portionFood.base_portion
                          : `${portionFood.base_portion} (${option.label})`}
                      </ThemedText>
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

      {renamingFood && (
        <Dialog title="Rename Food Item" cancel="Cancel" close={() => setRenamingFood(null)}>
          <TextInput
            value={nameDraft}
            onChangeText={setNameDraft}
            placeholder="Food name"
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
          <Button label="Save Name" onPress={applyRename} disabled={!nameDraft.trim()} />
        </Dialog>
      )}

      {overrideOpen && (
        <Dialog title="Override Corrected Total" cancel="Cancel" close={() => setOverrideOpen(false)}>
          <TextInput
            value={overrideDraft}
            onChangeText={setOverrideDraft}
            keyboardType="number-pad"
            placeholder="Calories (kcal)"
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
          <Button label="Apply Override" onPress={applyOverride} />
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
  emptyCard: {
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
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
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foodInfo: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  foodName: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  portionPill: {
    maxWidth: 132,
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
    flexShrink: 1,
  },
  totalsCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  totalLeft: {
    flex: 1,
    gap: 1,
  },
  totalTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  estimatedValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  horizontalDivider: {
    height: StyleSheet.hairlineWidth,
  },
  overrideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  correctedValue: {
    fontSize: 18,
    fontWeight: '800',
  },
  editBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disclaimerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: Spacing.two,
  },
  disclaimerText: {
    fontSize: 12,
    flexShrink: 1,
  },
  errorBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: Spacing.three,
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
