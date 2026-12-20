import { router } from 'expo-router';
import { useState } from 'react';
import {
  Keyboard,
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
import { type HealthDocument } from '@/components/health/data';
import { HealthIllustration } from '@/components/health/illustrations';
import { useHealthRecords } from '@/components/health/store';
import { Icon } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function HealthRecordsScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const {
    profiles,
    activeProfileId,
    activeProfile,
    setActiveProfileId,
    documents,
    measurements,
    addProfile,
  } = useHealthRecords();

  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberRelation, setMemberRelation] = useState('Family');

  const query = search.trim().toLowerCase();
  const profileDocs = documents.filter((doc) => doc.family_profile_id === activeProfileId);
  const filteredDocs = profileDocs.filter((doc) => {
    if (!query) return true;
    const metricNames = measurements
      .filter((m) => m.document_id === doc.id)
      .map((m) => m.metric_name);
    return [doc.title, doc.record_date, doc.file_name, ...metricNames].some((value) =>
      value.toLowerCase().includes(query),
    );
  });

  function openDocument(doc: HealthDocument) {
    Keyboard.dismiss();
    router.push({ pathname: '/health/details', params: { id: doc.id } });
  }

  function handleAddMember() {
    if (!memberName.trim()) return;
    addProfile(memberName, memberRelation.trim() || 'Family');
    setMemberName('');
    setMemberRelation('Family');
    setAddOpen(false);
  }

  const primaryGradient =
    Platform.OS === 'web'
      ? { backgroundImage: theme.buttonGradient }
      : { experimental_backgroundImage: theme.buttonGradient };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <View style={styles.pageWrap}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}>
          <View style={styles.page}>
            <AppHeader />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}>
              {profiles.map((profile) => {
                const active = profile.id === activeProfileId;
                return (
                  <Pressable
                    key={profile.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setActiveProfileId(profile.id)}
                    style={({ pressed }) => [
                      styles.chip,
                      active
                        ? { backgroundColor: theme.button, borderColor: theme.button }
                        : { backgroundColor: theme.card, borderColor: theme.border },
                      pressed && styles.pressed,
                    ]}>
                    {active && (
                      <Glyph ios="checkmark" icon="check" size={14} color={theme.onButton} />
                    )}
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? theme.onButton : theme.text },
                      ]}>
                      {profile.label}
                    </Text>
                  </Pressable>
                );
              })}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add family profile"
                onPress={() => setAddOpen(true)}
                style={({ pressed }) => [
                  styles.chip,
                  { backgroundColor: theme.card, borderColor: theme.accent },
                  pressed && styles.pressed,
                ]}>
                <Glyph ios="plus" icon="add" size={14} color={theme.accent} />
                <Text style={[styles.chipText, { color: theme.accent }]}>Add</Text>
              </Pressable>
            </ScrollView>

            <View style={styles.hero}>
              <HealthIllustration kind="records" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Health Records
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Store and access your family&apos;s test and exam reports.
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
                placeholder="Search records (e.g., blood test, lipid panel)..."
                placeholderTextColor={theme.placeholder}
                returnKeyType="search"
                clearButtonMode="while-editing"
                accessibilityLabel="Search health records"
                style={[Typography.input, styles.searchInput, { color: theme.text }]}
              />
            </View>

            <View style={styles.list}>
              {filteredDocs.map((doc) => {
                const verified = doc.review_status === 'verified';
                const statusColor = verified ? theme.success : theme.warning;
                const statusBg = verified ? theme.success + '18' : theme.warning + '18';

                return (
                  <Pressable
                    key={doc.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${doc.title}, Record Date ${doc.record_date}`}
                    onPress={() => openDocument(doc)}
                    style={({ pressed }) => [card, styles.recordCard, pressed && styles.pressed]}>
                    <View style={[styles.iconBadge, { backgroundColor: theme.tile }]}>
                      <Glyph
                        ios={doc.icon.ios}
                        icon={doc.icon.android}
                        size={22}
                        color={theme.accent}
                      />
                    </View>

                    <View style={styles.cardBody}>
                      <ThemedText style={Typography.heading}>{doc.title}</ThemedText>
                      <View style={styles.dateRow}>
                        <Icon name="calendar" size={13} color="textSecondary" />
                        <ThemedText themeColor="textSecondary" style={Typography.caption}>
                          Record Date: {doc.record_date}
                        </ThemedText>
                      </View>
                      <View style={styles.pillRow}>
                        <View style={[styles.pill, { backgroundColor: theme.tile }]}>
                          <Text style={[styles.pillText, { color: theme.accent }]}>
                            Patient: {activeProfile.name}
                          </Text>
                        </View>
                        <View style={[styles.pill, { backgroundColor: statusBg }]}>
                          <Text style={[styles.pillText, { color: statusColor }]}>
                            Status: {verified ? 'Verified' : 'Pending Review'}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <Glyph
                      ios="chevron.right"
                      icon="chevron_right"
                      size={18}
                      color={theme.textSecondary}
                    />
                  </Pressable>
                );
              })}

              {filteredDocs.length === 0 && (
                <View style={[card, styles.emptyCard]}>
                  <ThemedText themeColor="textSecondary" style={Typography.body}>
                    No health records found for {activeProfile.label}.
                  </ThemedText>
                </View>
              )}
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/documents/upload')}
            style={({ pressed }) => [
              styles.ctaButton,
              { backgroundColor: theme.button },
              primaryGradient,
              pressed && styles.pressed,
            ]}>
            <Glyph ios="icloud.and.arrow.up" icon="cloud_upload" size={20} color={theme.onButton} />
            <Text style={[Typography.button, { color: theme.onButton }]}>Upload New Report</Text>
          </Pressable>
        </View>
      </View>

      {addOpen && (
        <Dialog title="Add Family Profile" cancel="Cancel" close={() => setAddOpen(false)}>
          <TextInput
            value={memberName}
            onChangeText={setMemberName}
            placeholder="Name (e.g., Priya)"
            placeholderTextColor={theme.placeholder}
            style={[
              styles.modalInput,
              {
                backgroundColor: theme.input,
                borderColor: theme.inputBorder,
                color: theme.text,
              },
            ]}
          />
          <TextInput
            value={memberRelation}
            onChangeText={setMemberRelation}
            placeholder="Relationship (e.g., Sister)"
            placeholderTextColor={theme.placeholder}
            style={[
              styles.modalInput,
              {
                backgroundColor: theme.input,
                borderColor: theme.inputBorder,
                color: theme.text,
              },
            ]}
          />
          <Button label="Add Profile" onPress={handleAddMember} disabled={!memberName.trim()} />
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
  chipRow: {
    gap: Spacing.two,
    paddingVertical: 2,
  },
  chip: {
    minHeight: 36,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipText: {
    fontSize: 13,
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
    gap: Spacing.two,
  },
  recordCard: {
    padding: Spacing.three,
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
    alignSelf: 'flex-start',
  },
  cardBody: {
    flex: 1,
    gap: 4,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  pillText: {
    fontSize: 11,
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
