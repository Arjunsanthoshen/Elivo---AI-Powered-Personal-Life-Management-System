import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import {
  buildNumericTrendSeries,
  NON_DIAGNOSTIC_DISCLAIMER,
  type NumericMetricOption,
} from '@/components/health/data';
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
  const { metric: paramMetric, unit: paramUnit } = useLocalSearchParams<{
    metric?: string;
    unit?: string;
  }>();

  const {
    profiles,
    activeProfileId,
    activeProfile,
    setActiveProfileId,
    measurements,
    loading,
    error,
    refresh,
  } = useHealthRecords();

  const [profilePickerOpen, setProfilePickerOpen] = useState(false);
  const [metricPickerOpen, setMetricPickerOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Group distinct { measurement_name, unit } pairs where numeric_value IS NOT NULL.
  const metricOptions = useMemo<NumericMetricOption[]>(() => {
    const map = new Map<string, NumericMetricOption>();
    for (const item of measurements) {
      if (item.numeric_value === null || item.measured_on === null) continue;
      const unit = item.unit ?? '';
      const key = `${item.measurement_name}::${unit}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          measurement_name: item.measurement_name,
          unit,
          key,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.measurement_name.localeCompare(b.measurement_name),
    );
  }, [measurements]);

  const initialKey =
    typeof paramMetric === 'string'
      ? (metricOptions.find(
          (o) =>
            o.measurement_name === paramMetric &&
            (typeof paramUnit !== 'string' || o.unit === paramUnit),
        )?.key ?? metricOptions[0]?.key ?? '')
      : (metricOptions[0]?.key ?? '');

  const [selectedKey, setSelectedKey] = useState(initialKey);
  const activeOption =
    metricOptions.find((o) => o.key === selectedKey) ?? metricOptions[0] ?? null;

  const trend = useMemo(
    () =>
      activeOption
        ? buildNumericTrendSeries(
            measurements,
            activeOption.measurement_name,
            activeOption.unit,
          )
        : null,
    [measurements, activeOption],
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
                accessibilityLabel={`Showing ${activeProfile.full_name}. Tap to switch profile.`}
                onPress={() => setProfilePickerOpen(true)}
                style={({ pressed }) => [
                  styles.showingChip,
                  { backgroundColor: theme.tile, borderColor: theme.divider },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.showingText, { color: theme.accent }]}>
                  Showing: {activeProfile.full_name}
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

            {loading ? (
              <View style={[card, styles.stateCard]}>
                <ActivityIndicator color={theme.accent} />
                <ThemedText themeColor="textSecondary" style={Typography.caption}>
                  Loading lab trends...
                </ThemedText>
              </View>
            ) : error ? (
              <View style={[card, styles.stateCard]}>
                <ThemedText themeColor="error" style={Typography.body}>
                  {error}
                </ThemedText>
                <Button label="Retry" variant="outline" onPress={() => void refresh()} />
              </View>
            ) : activeOption && trend ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Selected metric: ${activeOption.measurement_name}`}
                  onPress={() => setMetricPickerOpen(true)}
                  style={({ pressed }) => [card, styles.selector, pressed && styles.pressed]}>
                  <View style={[styles.selectorIcon, { backgroundColor: theme.tile }]}>
                    <Glyph ios="flask.fill" icon="science" size={18} color={theme.accent} />
                  </View>
                  <ThemedText style={styles.selectorText}>
                    {activeOption.measurement_name}
                    {activeOption.unit ? ` (${activeOption.unit})` : ''}
                  </ThemedText>
                  <Glyph
                    ios="chevron.down"
                    icon="keyboard_arrow_down"
                    size={20}
                    color={theme.textSecondary}
                  />
                </Pressable>

                <TrendChartCard trend={trend} />
              </>
            ) : (
              <View style={[card, styles.stateCard]}>
                <ThemedText themeColor="textSecondary" style={Typography.body}>
                  No numeric lab measurements found for {activeProfile.full_name}.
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
                {NON_DIAGNOSTIC_DISCLAIMER}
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
                      {profile.full_name}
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
            {metricOptions.map((option) => {
              const active = option.key === activeOption?.key;
              return (
                <Pressable
                  key={option.key}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => {
                    setSelectedKey(option.key);
                    setMetricPickerOpen(false);
                  }}
                  style={[styles.optionRow, { borderColor: theme.divider }]}>
                  <View style={styles.optionLeft}>
                    <ThemedText style={styles.optionName}>{option.measurement_name}</ThemedText>
                    <ThemedText themeColor="textSecondary" style={Typography.compact}>
                      {option.unit || 'No unit'} • {option.count} reading
                      {option.count === 1 ? '' : 's'}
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

      {exportOpen && trend && (
        <Dialog
          title="Doctor Summary Export"
          cancel="Close"
          close={() => setExportOpen(false)}>
          <View style={[styles.summaryBox, { backgroundColor: theme.summary, borderColor: theme.divider }]}>
            <ThemedText style={styles.optionName}>
              {activeProfile.full_name} • {trend.metric_name}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              Latest ({latest?.date}): {latest?.value} {trend.unit}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              Readings recorded: {trend.series.length}
            </ThemedText>
            {trend.series.length > 1 && (
              <ThemedText style={Typography.caption}>
                Change since {first?.date}: {delta > 0 ? `+${delta}` : delta} {trend.unit}
              </ThemedText>
            )}
          </View>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            {NON_DIAGNOSTIC_DISCLAIMER}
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
  stateCard: {
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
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
