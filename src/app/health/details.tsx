import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { getHealthRecord, initialBiomarkers, type Biomarker } from '@/components/health/data';
import { HealthIllustration } from '@/components/health/illustrations';
import { PdfBadge } from '@/components/reminders/ui';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function ReportDetailsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const record = getHealthRecord(typeof id === 'string' ? id : undefined);
  const biomarkers = initialBiomarkers.filter((item) => record.biomarkerIds.includes(item.id));
  const [previewOpen, setPreviewOpen] = useState(false);

  const defaultBiomarkerId =
    biomarkers.find((item) => item.id === 'total-cholesterol')?.id ?? biomarkers[0]?.id ?? 'total-cholesterol';

  function openTrend(biomarkerId: string) {
    router.push({
      pathname: '/health/trends',
      params: { biomarker: biomarkerId, recordId: record.id },
    });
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
              <HealthIllustration kind="details" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                {record.title}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Report details and extracted values.
              </ThemedText>
            </View>

            <View style={[card, styles.attachmentCard]}>
              <PdfBadge />
              <View style={styles.attachmentMeta}>
                <ThemedText numberOfLines={1} style={styles.fileName}>
                  {record.fileName}
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={Typography.caption}>
                  Source: {record.fileSource} • {record.fileSize}
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Preview ${record.fileName}`}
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
              <ThemedText style={Typography.heading}>Extracted Values</ThemedText>
              <View style={styles.biomarkerList}>
                {biomarkers.map((item: Biomarker) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, ${item.date}, ${item.value} ${item.unit}`}
                    onPress={() => openTrend(item.id)}
                    style={({ pressed }) => [card, styles.biomarkerCard, pressed && styles.pressed]}>
                    <View style={[styles.iconBadge, { backgroundColor: theme.tile }]}>
                      <Glyph
                        ios={item.icon.ios}
                        icon={item.icon.android}
                        size={20}
                        color={theme.accent}
                      />
                    </View>
                    <View style={styles.biomarkerInfo}>
                      <ThemedText style={styles.biomarkerName}>{item.name}</ThemedText>
                      <ThemedText themeColor="textSecondary" style={Typography.caption}>
                        {item.date}
                      </ThemedText>
                    </View>
                    <ThemedText style={styles.biomarkerValue}>
                      {item.value} {item.unit}
                    </ThemedText>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => openTrend(defaultBiomarkerId)}
            style={({ pressed }) => [
              styles.ctaButton,
              { backgroundColor: theme.button },
              primaryGradient,
              pressed && styles.pressed,
            ]}>
            <Glyph ios="doc.text.magnifyingglass" icon="manage_search" size={20} color={theme.onButton} />
            <Text style={[Typography.button, { color: theme.onButton }]}>
              Review Extracted Values
            </Text>
          </Pressable>
        </View>
      </View>

      {previewOpen && (
        <Dialog title={record.fileName} cancel="Close" close={() => setPreviewOpen(false)}>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            {record.fileSource} • {record.fileSize} • {record.recordDate}
          </ThemedText>
          <View style={[styles.previewBox, { backgroundColor: theme.summary, borderColor: theme.divider }]}>
            {record.summaryNotes.map((note) => (
              <ThemedText key={note} style={Typography.caption}>
                • {note}
              </ThemedText>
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
  biomarkerList: {
    gap: Spacing.two,
  },
  biomarkerCard: {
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
  biomarkerInfo: {
    flex: 1,
    gap: 2,
  },
  biomarkerName: {
    fontSize: 15,
    fontWeight: '700',
  },
  biomarkerValue: {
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
  previewBox: {
    padding: Spacing.three,
    borderRadius: 12,
    borderWidth: 1,
    gap: Spacing.one,
  },
  pressed: {
    opacity: 0.78,
  },
});
