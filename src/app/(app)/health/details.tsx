import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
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
import { formatMeasurementDisplay, type HealthMeasurement } from '@/components/health/data';
import { HealthIllustration } from '@/components/health/illustrations';
import { useHealthRecords } from '@/components/health/store';
import { PdfBadge } from '@/components/reminders/ui';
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
    updateMeasurement,
    verifyDocumentMeasurements,
  } = useHealthRecords();

  const [previewOpen, setPreviewOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});

  const doc =
    documents.find((d) => d.id === id) ??
    documents.find((d) => d.family_profile_id === activeProfile.id) ??
    documents[0];

  const docPatient =
    profiles.find((p) => p.id === doc?.family_profile_id) ?? activeProfile;

  const docMeasurements = measurements.filter((m) => m.document_id === doc?.id);

  function openTrends(metricName: string, isNumeric: boolean) {
    if (!isNumeric) return;
    router.push({
      pathname: '/health/trends',
      params: { metric: metricName },
    });
  }

  function openVerifyModal() {
    const initial: Record<string, string> = {};
    for (const m of docMeasurements) {
      initial[m.id] =
        m.numeric_value !== null ? String(m.numeric_value) : (m.text_value ?? '');
    }
    setDraftValues(initial);
    setVerifyOpen(true);
  }

  function confirmVerification() {
    if (!doc) return;
    for (const m of docMeasurements) {
      const raw = draftValues[m.id]?.trim() ?? '';
      if (m.numeric_value !== null) {
        const parsed = Number(raw);
        if (!Number.isNaN(parsed) && raw !== '') {
          updateMeasurement(m.id, { numeric_value: parsed, review_status: 'verified' });
        } else {
          updateMeasurement(m.id, { review_status: 'verified' });
        }
      } else {
        updateMeasurement(m.id, {
          text_value: raw || m.text_value,
          review_status: 'verified',
        });
      }
    }
    verifyDocumentMeasurements(doc.id);
    setVerifyOpen(false);
  }

  const primaryGradient =
    Platform.OS === 'web'
      ? { backgroundImage: theme.buttonGradient }
      : { experimental_backgroundImage: theme.buttonGradient };

  if (!doc) return null;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <View style={styles.pageWrap}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.page}>
            <AppHeader back />

            <View style={styles.patientPillWrap}>
              <View style={[styles.patientPill, { backgroundColor: theme.tile }]}>
                <Text style={[styles.patientPillText, { color: theme.accent }]}>
                  Patient: {docPatient.name}
                </Text>
              </View>
            </View>

            <View style={styles.hero}>
              <HealthIllustration kind="details" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                {doc.title}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Report details and extracted values
              </ThemedText>
            </View>

            <View style={[card, styles.attachmentCard]}>
              <PdfBadge />
              <View style={styles.attachmentMeta}>
                <ThemedText numberOfLines={1} style={styles.fileName}>
                  {doc.file_name}
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={Typography.caption}>
                  Source: {doc.file_source} • {doc.file_size}
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Preview ${doc.file_name}`}
                onPress={() => setPreviewOpen(true)}
                style={({ pressed }) => [
                  styles.previewButton,
                  { backgroundColor: theme.tile },
                  pressed && styles.pressed,
                ]}>
                <Glyph ios="eye.fill" icon="visibility" size={18} color={theme.accent} />
              </Pressable>
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <ThemedText style={Typography.heading}>Extracted Values</ThemedText>
                <ThemedText themeColor="textSecondary" style={Typography.compact}>
                  Review status shown
                </ThemedText>
              </View>

              <View style={[card, styles.valuesCard]}>
                {docMeasurements.map((item: HealthMeasurement, index) => {
                  const verified = item.review_status === 'verified';
                  const statusColor = verified ? theme.success : theme.warning;
                  const statusBg = verified ? theme.success + '18' : theme.warning + '18';
                  const isNumeric = item.numeric_value !== null;

                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole={isNumeric ? 'button' : 'text'}
                      onPress={() => openTrends(item.metric_name, isNumeric)}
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
                          ios={item.icon.ios}
                          icon={item.icon.android}
                          size={19}
                          color={theme.accent}
                        />
                      </View>
                      <View style={styles.measurementInfo}>
                        <ThemedText style={styles.measurementName}>{item.metric_name}</ThemedText>
                        <ThemedText themeColor="textSecondary" style={Typography.compact}>
                          {item.recorded_at}
                        </ThemedText>
                      </View>
                      <View style={styles.measurementRight}>
                        <ThemedText style={styles.measurementValue}>
                          {formatMeasurementDisplay(item)}
                        </ThemedText>
                        <View style={[styles.statusBadge, { backgroundColor: statusBg }]}>
                          <Text style={[styles.statusText, { color: statusColor }]}>
                            {verified ? 'Verified' : 'Pending Review'}
                          </Text>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </ScrollView>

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
      </View>

      {previewOpen && (
        <Dialog title={doc.file_name} cancel="Close" close={() => setPreviewOpen(false)}>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            {doc.file_source} • {doc.file_size} • {doc.record_date}
          </ThemedText>
          <View style={[styles.previewBox, { backgroundColor: theme.summary, borderColor: theme.divider }]}>
            {doc.summary_notes.map((note) => (
              <ThemedText key={note} style={Typography.caption}>
                • {note}
              </ThemedText>
            ))}
          </View>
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
                  <ThemedText style={styles.measurementName}>{item.metric_name}</ThemedText>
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

            <View style={styles.modalActions}>
              <Button label="Confirm & Verify" onPress={confirmVerification} />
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
  previewBox: {
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
    gap: Spacing.one,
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
