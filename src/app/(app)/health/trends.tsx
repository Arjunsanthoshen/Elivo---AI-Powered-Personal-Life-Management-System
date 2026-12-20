import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { buildNumericTrendSeries } from '@/components/health/data';
import { HealthIllustration } from '@/components/health/illustrations';
import { useHealthRecords } from '@/components/health/store';
import { TrendChartCard } from '@/components/health/trend-chart';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function HealthTrendsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { metric: paramMetric } = useLocalSearchParams<{ metric?: string }>();
  const { profiles, activeProfileId, activeProfile, setActiveProfileId, measurements } =
    useHealthRecords();

  const [profilePickerOpen, setProfilePickerOpen] = useState(false);
  const [metricPickerOpen, setMetricPickerOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const profileMeasurements = useMemo(
    () => measurements.filter((m) => m.family_profile_id === activeProfileId),
    [measurements, activeProfileId],
  );

  // Exclude non-numeric (text_value-only) measurements so the chart never breaks.
  const numericMetricNames = useMemo(() => {
    const seen = new Set<string>();
    for (const item of profileMeasurements) {
      if (item.numeric_value !== null) {
        seen.add(item.metric_name);
      }
    }
    return Array.from(seen);
  }, [profileMeasurements]);

  const initialMetric =
    typeof paramMetric === 'string' && numericMetricNames.includes(paramMetric)
      ? paramMetric
      : numericMetricNames.includes('Total Cholesterol')
        ? 'Total Cholesterol'
        : (numericMetricNames[0] ?? '');

  const [selectedMetric, setSelectedMetric] = useState(initialMetric);
  const activeMetric = numericMetricNames.includes(selectedMetric)
    ? selectedMetric
    : (numericMetricNames[0] ?? '');

  const trend = useMemo(
    () => (activeMetric ? buildNumericTrendSeries(profileMeasurements, activeMetric) : null),
    [profileMeasurements, activeMetric],
  );

  const first = trend?.series[0];
  const latest = trend?.series[trend.series.length - 1];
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

            <View style={styles.showingWrap}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Showing ${activeProfile.name}. Tap to switch profile.`}
                onPress={() => setProfilePickerOpen(true)}
                style={({ pressed }) => [
                  styles.showingChip,
                  { backgroundColor: theme.tile, borderColor: theme.divider },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.showingText, { color: theme.accent }]}>
                  Showing: {activeProfile.name}
                </Text>
                <Glyph
                  ios="chevron.down"
                  icon="keyboard_arrow_down"
                  size={14}
                  color={theme.accent}
                />
              </Pressable>
            </View>

            <View style={styles.hero}>
              <HealthIllustration kind="trends" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Health Trends
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Track how your lab values change over time.
              </ThemedText>
            </View>

            {numericMetricNames.length > 0 ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Selected metric: ${activeMetric}`}
                  onPress={() => setMetricPickerOpen(true)}
                  style={({ pressed }) => [card, styles.selector, pressed && styles.pressed]}>
                  <View style={[styles.selectorIcon, { backgroundColor: theme.tile }]}>
                    <Glyph ios="flask.fill" icon="science" size={18} color={theme.accent} />
                  </View>
                  <ThemedText style={styles.selectorText}>{activeMetric}</ThemedText>
                  <Glyph
                    ios="chevron.down"
                    icon="keyboard_arrow_down"
                    size={20}
                    color={theme.textSecondary}
                  />
                </Pressable>

                {trend && <TrendChartCard trend={trend} />}
              </>
            ) : (
              <View style={[card, styles.emptyCard]}>
                <ThemedText themeColor="textSecondary" style={Typography.body}>
                  No numeric lab measurements available to chart for {activeProfile.name}.
                </ThemedText>
              </View>
            )}

            <View
              style={[
                styles.disclaimerBox,
                { backgroundColor: theme.backgroundElement, borderColor: theme.divider },
              ]}>
              <Glyph
                ios="exclamationmark.triangle.fill"
                icon="warning"
                size={16}
                color={theme.warning}
              />
              <ThemedText themeColor="textSecondary" style={styles.disclaimerText}>
                For tracking and informational use only — not a medical diagnosis.
              </ThemedText>
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Pressable
            accessibilityRole="button"
            disabled={!trend}
            onPress={() => setExportOpen(true)}
            style={({ pressed }) => [
              styles.ctaButton,
              { backgroundColor: theme.button },
              primaryGradient,
              (!trend || pressed) && styles.pressed,
            ]}>
            <Glyph ios="stethoscope" icon="stethoscope" size={20} color={theme.onButton} />
            <Text style={[Typography.button, { color: theme.onButton }]}>
              Export Summary for Doctor
            </Text>
          </Pressable>
        </View>
      </View>

      <Modal
        transparent
        visible={profilePickerOpen}
        animationType="fade"
        onRequestClose={() => setProfilePickerOpen(false)}>
        <Pressable
          style={[styles.scrim, { backgroundColor: theme.scrim }]}
          onPress={() => setProfilePickerOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: theme.card }]}>
            <ThemedText style={Typography.heading}>Select Family Profile</ThemedText>
            {profiles.map((profile) => {
              const active = profile.id === activeProfileId;
              return (
                <Pressable
                  key={profile.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => {
                    setActiveProfileId(profile.id);
                    setProfilePickerOpen(false);
                  }}
                  style={[styles.optionRow, { borderColor: theme.divider }]}>
                  <View style={styles.optionLeft}>
                    <ThemedText style={styles.optionName}>{profile.label}</ThemedText>
                    <ThemedText themeColor="textSecondary" style={Typography.compact}>
                      {profile.name}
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

      <Modal
        transparent
        visible={metricPickerOpen}
        animationType="fade"
        onRequestClose={() => setMetricPickerOpen(false)}>
        <Pressable
          style={[styles.scrim, { backgroundColor: theme.scrim }]}
          onPress={() => setMetricPickerOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: theme.card }]}>
            <ThemedText style={Typography.heading}>Select Numeric Metric</ThemedText>
            {numericMetricNames.map((metricName) => {
              const active = metricName === activeMetric;
              return (
                <Pressable
                  key={metricName}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => {
                    setSelectedMetric(metricName);
                    setMetricPickerOpen(false);
                  }}
                  style={[styles.optionRow, { borderColor: theme.divider }]}>
                  <ThemedText style={styles.optionName}>{metricName}</ThemedText>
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

      {exportOpen && trend && (
        <Dialog
          title="Doctor Summary Export"
          cancel="Close"
          close={() => setExportOpen(false)}>
          <View style={[styles.summaryBox, { backgroundColor: theme.summary, borderColor: theme.divider }]}>
            <ThemedText style={styles.optionName}>
              {activeProfile.name} • {trend.metric_name}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              Latest ({latest?.date}): {latest?.value} {trend.unit}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              Reference Range: {trend.referenceRange}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              Change since {first?.date}: {delta > 0 ? `+${delta}` : delta} {trend.unit}
            </ThemedText>
          </View>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            For tracking and informational use only — share these recorded values with your physician.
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
  showingWrap: {
    alignItems: 'center',
    marginTop: -6,
  },
  showingChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  showingText: {
    fontSize: 12,
    fontWeight: '700',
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
  emptyCard: {
    padding: Spacing.four,
    alignItems: 'center',
  },
  disclaimerBox: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  disclaimerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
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
