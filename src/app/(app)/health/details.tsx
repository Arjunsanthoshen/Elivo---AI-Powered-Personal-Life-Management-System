import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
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
import {
  formatFileSize,
  formatMeasurementDisplay,
  formatRecordDate,
  measurementIcon,
  type HealthMeasurement,
} from '@/components/health/data';
import { HealthIllustration } from '@/components/health/illustrations';
import { useHealthRecords } from '@/components/health/store';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function ReportDetailsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const {
    profiles,
    activeProfile,
    documents,
    measurements,
    loading,
    error,
    refresh,
    updateMeasurements,
    getSignedPreviewUrl,
  } = useHealthRecords();

  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});

  const doc = documents.find((d) => d.id === id);
  const docPatient =
    profiles.find((p) => p.id === (doc?.family_profile_id ?? 'self')) ?? activeProfile;
  const docMeasurements = doc
    ? measurements.filter((m) => m.source_document_id === doc.id)
    : [];

  function openTrends(metricName: string, unit: string | null, isNumeric: boolean) {
    if (!isNumeric) return;
    router.push({
      pathname: '/health/trends',
      params: { metric: metricName, unit: unit ?? '' },
    });
  }

  async function handlePreviewFile() {
    if (!doc || previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const signedUrl = await getSignedPreviewUrl(doc.storage_path);
      await WebBrowser.openBrowserAsync(signedUrl);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to open report preview.');
    } finally {
      setPreviewBusy(false);
    }
  }

  function openVerifyModal() {
    const initial: Record<string, string> = {};
    for (const m of docMeasurements) {
      initial[m.id] = m.numeric_value !== null ? String(m.numeric_value) : (m.text_value ?? '');
    }
    setDraftValues(initial);
    setSaveError(null);
    setVerifyOpen(true);
  }

  async function confirmVerification() {
    if (!doc || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updates = docMeasurements.map((m) => {
        const raw = draftValues[m.id]?.trim() ?? '';
        if (m.numeric_value !== null) {
          const parsed = Number(raw);
          return {
            id: m.id,
            numeric_value: !Number.isNaN(parsed) && raw !== '' ? parsed : m.numeric_value,
            text_value: m.text_value,
            review_status: 'verified' as const,
          };
        }
        return {
          id: m.id,
          numeric_value: m.numeric_value,
          text_value: raw || m.text_value,
          review_status: 'verified' as const,
        };
      });
      await updateMeasurements(updates);
      setVerifyOpen(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to verify measurements.');
    } finally {
      setSaving(false);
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

            {loading ? (
              <View style={[card, styles.stateCard]}>
                <ActivityIndicator color={theme.accent} />
                <ThemedText themeColor="textSecondary" style={Typography.caption}>
                  Loading report details...
                </ThemedText>
              </View>
            ) : error ? (
              <View style={[card, styles.stateCard]}>
                <ThemedText themeColor="error" style={Typography.body}>
                  {error}
                </ThemedText>
                <Button label="Retry" variant="outline" onPress={() => void refresh()} />
              </View>
            ) : !doc ? (
              <View style={[card, styles.stateCard]}>
                <ThemedText themeColor="textSecondary" style={Typography.body}>
                  Health record not found for this profile.
                </ThemedText>
              </View>
            ) : (
              <>
                <View style={styles.patientPillWrap}>
                  <View style={[styles.patientPill, { backgroundColor: theme.tile }]}>
                    <Text style={[styles.patientPillText, { color: theme.accent }]}>
                      Patient: {docPatient.full_name}
                    </Text>
                  </View>
                </View>

                <View style={styles.hero}>
                  <HealthIllustration kind="details" />
                  <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                    {doc.title}
                  </ThemedText>
                  <ThemedText
                    themeColor="textSecondary"
                    style={[Typography.caption, styles.subtitle]}>
                    Report details and extracted values
                  </ThemedText>
                </View>

                <View style={[card, styles.attachmentCard]}>
                  <FileTypeIcon mimeType={doc.mime_type} name={doc.title} storagePath={doc.storage_path} />
                  <View style={styles.attachmentMeta}>
                    <ThemedText numberOfLines={1} style={styles.fileName}>
                      {doc.title}
                    </ThemedText>
                    <ThemedText themeColor="textSecondary" style={Typography.caption}>
                      Source: Uploaded Report • {formatFileSize(doc.file_size_bytes)}
                    </ThemedText>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Preview uploaded report"
                    disabled={previewBusy}
                    onPress={() => void handlePreviewFile()}
                    style={({ pressed }) => [
                      styles.previewButton,
                      { backgroundColor: theme.tile },
                      (pressed || previewBusy) && styles.pressed,
                    ]}>
                    {previewBusy ? (
                      <ActivityIndicator size="small" color={theme.accent} />
                    ) : (
                      <Glyph ios="eye.fill" icon="visibility" size={18} color={theme.accent} />
                    )}
                  </Pressable>
                </View>

                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <ThemedText style={Typography.heading}>Extracted Values</ThemedText>
                    <ThemedText themeColor="textSecondary" style={Typography.compact}>
                      Review status shown
                    </ThemedText>
                  </View>

                  {docMeasurements.length > 0 ? (
                    <View style={[card, styles.valuesCard]}>
                      {docMeasurements.map((item: HealthMeasurement, index) => {
                        const verified = item.review_status === 'verified';
                        const dismissed = item.review_status === 'dismissed';
                        const statusColor = verified
                          ? theme.success
                          : dismissed
                            ? theme.textSecondary
                            : theme.warning;
                        const statusBg = statusColor + '18';
                        const isNumeric = item.numeric_value !== null;
                        const icon = measurementIcon(item.measurement_name);

                        return (
                          <Pressable
                            key={item.id}
                            accessibilityRole={isNumeric ? 'button' : 'text'}
                            onPress={() => openTrends(item.measurement_name, item.unit, isNumeric)}
                            style={({ pressed }) => [
                              styles.measurementRow,
                              index > 0 && {
                                borderTopWidth: StyleSheet.hairlineWidth,
                                borderColor: theme.divider,
                              },
                              isNumeric && pressed && styles.pressed,
                            ]}>
                            <View style={[styles.iconBadge, { backgroundColor: theme.tile }]}>
                              <Glyph
                                ios={icon.ios}
                                icon={icon.android}
                                size={19}
                                color={theme.accent}
                              />
                            </View>
                            <View style={styles.measurementInfo}>
                              <ThemedText style={styles.measurementName}>
                                {item.measurement_name}
                              </ThemedText>
                              <ThemedText themeColor="textSecondary" style={Typography.compact}>
                                {formatRecordDate(item.measured_on)}
                              </ThemedText>
                            </View>
                            <View style={styles.measurementRight}>
                              <ThemedText style={styles.measurementValue}>
                                {formatMeasurementDisplay(item)}
                              </ThemedText>
                              <View style={[styles.statusBadge, { backgroundColor: statusBg }]}>
                                <Text style={[styles.statusText, { color: statusColor }]}>
                                  {verified
                                    ? 'Verified'
                                    : dismissed
                                      ? 'Dismissed'
                                      : 'Pending Review'}
                                </Text>
                              </View>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : (
                    <View style={[card, styles.stateCard]}>
                      <ThemedText themeColor="textSecondary" style={Typography.caption}>
                        No measurements extracted for this report yet (status: {doc.processing_status}).
                      </ThemedText>
                    </View>
                  )}
                </View>
              </>
            )}
          </View>
        </ScrollView>

        {doc && docMeasurements.length > 0 && (
          <View style={[styles.footer, { backgroundColor: theme.background }]}>
            <Pressable
              accessibilityRole="button"
              onPress={openVerifyModal}
              style={({ pressed }) => [
                styles.ctaButton,
                { backgroundColor: theme.button },
                primaryGradient,
                pressed && styles.pressed,
              ]}>
              <Glyph
                ios="checkmark.shield.fill"
                icon="verified_user"
                size={20}
                color={theme.onButton}
              />
              <Text style={[Typography.button, { color: theme.onButton }]}>
                Review & Verify Values
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {previewError && (
        <Dialog title="Preview Unavailable" cancel="Close" close={() => setPreviewError(null)}>
          <ThemedText themeColor="error" style={Typography.caption}>
            {previewError}
          </ThemedText>
        </Dialog>
      )}

      <Modal
        transparent
        visible={verifyOpen}
        animationType="fade"
        onRequestClose={() => setVerifyOpen(false)}>
        <Pressable
          style={[styles.scrim, { backgroundColor: theme.scrim }]}
          onPress={() => setVerifyOpen(false)}>
          <Pressable
            style={[styles.sheet, { backgroundColor: theme.card }]}
            onPress={(e) => e.stopPropagation()}>
            <ThemedText style={Typography.heading}>Review & Verify Values</ThemedText>
            <ThemedText themeColor="textSecondary" style={Typography.caption}>
              Confirm or adjust extracted measurements before marking them verified.
            </ThemedText>

            {docMeasurements.map((item) => (
              <View key={item.id} style={styles.editRow}>
                <View style={styles.editLabelWrap}>
                  <ThemedText style={styles.measurementName}>{item.measurement_name}</ThemedText>
                  {!!item.unit && (
                    <ThemedText themeColor="textSecondary" style={Typography.compact}>
                      Unit: {item.unit}
                    </ThemedText>
                  )}
                </View>
                <TextInput
                  value={draftValues[item.id] ?? ''}
                  onChangeText={(text) =>
                    setDraftValues((prev) => ({ ...prev, [item.id]: text }))
                  }
                  keyboardType={item.numeric_value !== null ? 'decimal-pad' : 'default'}
                  style={[
                    styles.editInput,
                    {
                      backgroundColor: theme.input,
                      borderColor: theme.inputBorder,
                      color: theme.text,
                    },
                  ]}
                />
              </View>
            ))}

            {saveError && (
              <ThemedText themeColor="error" style={Typography.caption}>
                {saveError}
              </ThemedText>
            )}

            <View style={styles.modalActions}>
              <Button
                label={saving ? 'Saving...' : 'Confirm & Verify'}
                onPress={() => void confirmVerification()}
                disabled={saving}
              />
              <Button label="Cancel" variant="outline" onPress={() => setVerifyOpen(false)} />
            </View>
          </Pressable>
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
  patientPillWrap: {
    alignItems: 'center',
    marginTop: -6,
  },
  patientPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  patientPillText: {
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
  attachmentCard: {
    padding: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  attachmentMeta: {
    flex: 1,
    gap: 2,
  },
  fileName: {
    fontSize: 15,
    fontWeight: '700',
  },
  previewButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    gap: Spacing.two,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  valuesCard: {
    paddingHorizontal: Spacing.three,
  },
  measurementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
  },
  iconBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  measurementInfo: {
    flex: 1,
    gap: 2,
  },
  measurementName: {
    fontSize: 15,
    fontWeight: '700',
  },
  measurementRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  measurementValue: {
    fontSize: 15,
    fontWeight: '700',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statusText: {
    fontSize: 11,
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
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  editLabelWrap: {
    flex: 1,
  },
  editInput: {
    width: 120,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'right',
  },
  modalActions: {
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  pressed: {
    opacity: 0.78,
  },
});
