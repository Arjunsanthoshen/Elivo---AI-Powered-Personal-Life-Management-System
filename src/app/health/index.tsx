import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { initialBiomarkers, initialHealthRecords, type HealthRecord } from '@/components/health/data';
import { HealthIllustration } from '@/components/health/illustrations';
import { Icon } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function HealthRecordsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const [search, setSearch] = useState('');
  const [uploadTarget, setUploadTarget] = useState<HealthRecord | null>(null);
  const [uploadedNotice, setUploadedNotice] = useState<string>('');

  const query = search.trim().toLowerCase();
  const records = initialHealthRecords.filter((record) => {
    if (!query) return true;
    const markers = initialBiomarkers
      .filter((item) => record.biomarkerIds.includes(item.id))
      .map((item) => item.name);
    return [record.title, record.recordDate, record.fileName, ...markers].some((value) =>
      value.toLowerCase().includes(query),
    );
  });

  function openRecord(record: HealthRecord) {
    Keyboard.dismiss();
    router.push({ pathname: '/health/details', params: { id: record.id } });
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        <View style={styles.page}>
          <AppHeader />

          <View style={styles.hero}>
            <HealthIllustration kind="records" />
            <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
              Health Records
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
              Store and access your test and exam reports.
            </ThemedText>
          </View>

          <View
            style={[
              styles.searchBar,
              {
                backgroundColor: theme.input,
                borderColor: theme.inputBorder,
              },
            ]}>
            <Glyph ios="magnifyingglass" icon="search" size={20} color={theme.placeholder} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search records (e.g., blood test, eye exam)..."
              placeholderTextColor={theme.placeholder}
              returnKeyType="search"
              clearButtonMode="while-editing"
              accessibilityLabel="Search health records"
              style={[Typography.input, styles.searchInput, { color: theme.text }]}
            />
          </View>

          <View style={styles.list}>
            {records.map((record) => (
              <View key={record.id} style={[card, styles.recordCard]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${record.title}, Record Date ${record.recordDate}`}
                  onPress={() => openRecord(record)}
                  style={({ pressed }) => [styles.cardTopRow, pressed && styles.pressed]}>
                  <View style={[styles.iconBadge, { backgroundColor: theme.tile }]}>
                    <Glyph
                      ios={record.icon.ios}
                      icon={record.icon.android}
                      size={22}
                      color={theme.accent}
                    />
                  </View>
                  <View style={styles.cardMeta}>
                    <ThemedText style={Typography.heading}>{record.title}</ThemedText>
                    <View style={styles.dateRow}>
                      <Icon name="calendar" size={14} color="textSecondary" />
                      <ThemedText themeColor="textSecondary" style={Typography.caption}>
                        Record Date: {record.recordDate}
                      </ThemedText>
                    </View>
                  </View>
                  <Glyph ios="chevron.right" icon="chevron_right" size={18} color={theme.textSecondary} />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Upload Report for ${record.title}`}
                  onPress={() => {
                    Keyboard.dismiss();
                    setUploadTarget(record);
                  }}
                  style={({ pressed }) => [
                    styles.uploadButton,
                    {
                      backgroundColor: theme.card,
                      borderColor: theme.accent,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <Glyph ios="icloud.and.arrow.up" icon="cloud_upload" size={20} color={theme.accent} />
                  <ThemedText themeColor="accent" style={styles.uploadText}>
                    Upload Report
                  </ThemedText>
                </Pressable>
              </View>
            ))}

            {records.length === 0 && (
              <View style={[card, styles.emptyCard]}>
                <ThemedText themeColor="textSecondary" style={Typography.body}>
                  No matching health records found.
                </ThemedText>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {uploadTarget && (
        <Dialog
          title={`Upload ${uploadTarget.title} Report`}
          cancel="Cancel"
          close={() => setUploadTarget(null)}>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            Add a new PDF or scan to update your {uploadTarget.title.toLowerCase()} history and
            extracted lab values.
          </ThemedText>
          <Button
            label="Choose from Document Vault"
            onPress={() => {
              setUploadTarget(null);
              router.push('/documents/upload');
            }}
          />
          <Button
            label="Attach Sample PDF"
            variant="outline"
            onPress={() => {
              const title = uploadTarget.title;
              setUploadTarget(null);
              setUploadedNotice(`New ${title} PDF attached for this session.`);
            }}
          />
        </Dialog>
      )}

      {!!uploadedNotice && (
        <Dialog title="Report Uploaded" cancel="Done" close={() => setUploadedNotice('')}>
          <ThemedText>{uploadedNotice}</ThemedText>
        </Dialog>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
  },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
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
  searchBar: {
    minHeight: Controls.height,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  searchInput: {
    flex: 1,
    paddingVertical: Spacing.two,
  },
  list: {
    gap: Spacing.three,
  },
  recordCard: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  iconBadge: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardMeta: {
    flex: 1,
    gap: 3,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  uploadButton: {
    minHeight: 44,
    borderRadius: 999,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  uploadText: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptyCard: {
    padding: Spacing.four,
    alignItems: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
});
