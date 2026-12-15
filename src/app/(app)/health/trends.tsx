import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { getBiomarker, initialBiomarkers } from '@/components/health/data';
import { HealthIllustration } from '@/components/health/illustrations';
import { TrendChartCard } from '@/components/health/trend-chart';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function HealthTrendsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { biomarker: paramId, recordId } = useLocalSearchParams<{
    biomarker?: string;
    recordId?: string;
  }>();

  const initial = getBiomarker(typeof paramId === 'string' ? paramId : 'total-cholesterol');
  const [selectedId, setSelectedId] = useState(initial.id);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [doctorOpen, setDoctorOpen] = useState(false);

  const available = recordId
    ? initialBiomarkers.filter((item) => item.recordId === recordId)
    : initialBiomarkers;
  const options = available.length > 0 ? available : initialBiomarkers;
  const selected = getBiomarker(selectedId);

  const first = selected.series[0];
  const latest = selected.series[selected.series.length - 1];
  const delta = latest && first ? Number((latest.value - first.value).toFixed(2)) : 0;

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
              <HealthIllustration kind="trends" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Health Trends
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Track how your lab values change over time.
              </ThemedText>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Selected biomarker: ${selected.name}`}
              onPress={() => setPickerOpen(true)}
              style={({ pressed }) => [card, styles.selector, pressed && styles.pressed]}>
              <View style={[styles.selectorIcon, { backgroundColor: theme.tile }]}>
                <Glyph ios="flask.fill" icon="science" size={18} color={theme.accent} />
              </View>
              <ThemedText style={styles.selectorText}>{selected.name}</ThemedText>
              <Glyph ios="chevron.down" icon="keyboard_arrow_down" size={20} color={theme.textSecondary} />
            </Pressable>

            <TrendChartCard biomarker={selected} />
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setDoctorOpen(true)}
            style={({ pressed }) => [
              styles.ctaButton,
              { backgroundColor: theme.button },
              primaryGradient,
              pressed && styles.pressed,
            ]}>
            <Glyph ios="stethoscope" icon="stethoscope" size={20} color={theme.onButton} />
            <Text style={[Typography.button, { color: theme.onButton }]}>Discuss with Doctor</Text>
          </Pressable>
        </View>
      </View>

      <Modal
        transparent
        visible={pickerOpen}
        animationType="fade"
        onRequestClose={() => setPickerOpen(false)}>
        <Pressable
          style={[styles.scrim, { backgroundColor: theme.scrim }]}
          onPress={() => setPickerOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: theme.card }]}>
            <ThemedText style={Typography.heading}>Select Biomarker</ThemedText>
            {options.map((item) => {
              const active = item.id === selected.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => {
                    setSelectedId(item.id);
                    setPickerOpen(false);
                  }}
                  style={[styles.optionRow, { borderColor: theme.divider }]}>
                  <View style={styles.optionLeft}>
                    <ThemedText style={styles.optionName}>{item.name}</ThemedText>
                    <ThemedText themeColor="textSecondary" style={Typography.caption}>
                      Latest: {item.value} {item.unit}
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
        </Pressable>
      </Modal>

      {doctorOpen && (
        <Dialog title="Doctor Discussion Summary" cancel="Close" close={() => setDoctorOpen(false)}>
          <View style={[styles.summaryBox, { backgroundColor: theme.summary, borderColor: theme.divider }]}>
            <ThemedText style={styles.optionName}>{selected.name}</ThemedText>
            <ThemedText style={Typography.caption}>
              Latest ({latest?.date}): {latest?.value} {selected.unit}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              Reference Range: {selected.referenceRange}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              Change since {first?.date}: {delta > 0 ? `+${delta}` : delta} {selected.unit}
            </ThemedText>
          </View>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            Share these extracted values with your physician during your next consultation.
          </ThemedText>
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
  selector: {
    minHeight: 54,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  selectorIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectorText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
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
  optionName: {
    fontSize: 15,
    fontWeight: '700',
  },
  summaryBox: {
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  pressed: {
    opacity: 0.78,
  },
});
