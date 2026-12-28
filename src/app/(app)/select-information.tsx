import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { useResume } from '@/components/resume/store';
import type { ResumeSectionKey, SourceItem } from '@/components/resume/types';
import {
  CategoryIcon,
  CheckMark,
  ResumeIllustration,
  ResumeIntro,
  ResumePage,
  ResumeTopBar,
  useResumePalette,
} from '@/components/resume-ui';

const PRIMARY_SECTIONS: {
  key: Exclude<ResumeSectionKey, 'certifications_achievements'>;
  title: string;
  icon: string;
}[] = [
  { key: 'education', title: 'Education', icon: '\u{1F393}' },
  { key: 'skills', title: 'Skills', icon: '</>' },
  { key: 'projects', title: 'Projects', icon: '\u25A4' },
  { key: 'internships', title: 'Internships', icon: '\u{1F4BC}' },
];

export default function SelectInformationScreen() {
  const palette = useResumePalette();
  const {
    jobDescription,
    sourceData,
    loadingSource,
    sourceError,
    refreshSourceData,
    selectedItemIds,
    toggleItem,
    toggleSection,
    addCustomCertification,
    keywordMatch,
    matchingKeywords,
    matchError,
    runKeywordMatch,
    generating,
    generateError,
    generateResume,
  } = useResume();

  const [expanded, setExpanded] = useState<ResumeSectionKey | null>('projects');
  const [addCertVisible, setAddCertVisible] = useState(false);
  const [certTitle, setCertTitle] = useState('');
  const [certIssuer, setCertIssuer] = useState('');
  const [certDate, setCertDate] = useState('');

  const selectedSet = useMemo(() => new Set(selectedItemIds), [selectedItemIds]);
  const hasJd = jobDescription.trim().length > 0;

  useEffect(() => {
    if (hasJd && sourceData) {
      void runKeywordMatch();
    }
    // Re-evaluate only when JD or sourceData loads initially; manual refresh also available
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasJd, !!sourceData]);

  async function handleGenerate() {
    const version = await generateResume();
    if (version) {
      router.push('./resume-preview');
    }
  }

  function handleSaveCert() {
    if (!certTitle.trim()) return;
    addCustomCertification(certTitle, certIssuer, certDate);
    setCertTitle('');
    setCertIssuer('');
    setCertDate('');
    setAddCertVisible(false);
    setExpanded('certifications_achievements');
  }

  const certItems = sourceData?.certifications_achievements ?? [];
  const selectedCertCount = certItems.filter((item) => selectedSet.has(item.id)).length;
  const firstMissingSection = keywordMatch?.missing_keywords?.[0]?.suggested_section;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]} edges={['top', 'bottom']}>
      <ResumePage
        footer={
          <View style={[styles.footer, { backgroundColor: palette.background }]}>
            {hasJd && (
              <Pressable
                onPress={() => void runKeywordMatch()}
                style={[styles.matchBar, { backgroundColor: '#ECFDFB', borderColor: '#CCFBF1' }]}>
                {matchingKeywords ? (
                  <View style={styles.matchRow}>
                    <ActivityIndicator size="small" color={palette.teal} />
                    <Text style={[styles.matchText, { color: palette.ink }]}>
                      Checking JD Keyword Match...
                    </Text>
                  </View>
                ) : matchError ? (
                  <Text style={[styles.matchText, { color: '#B32636' }]}>{matchError}</Text>
                ) : keywordMatch && !keywordMatch.skipped ? (
                  <View style={styles.matchRow}>
                    <Text style={[styles.matchText, { color: palette.ink }]}>
                      JD Keyword Match: {keywordMatch.match_count}/{keywordMatch.total_keywords} found
                    </Text>
                    {keywordMatch.missing_keywords.length > 0 && (
                      <View style={styles.missingPill}>
                        <Text style={styles.missingPillText}>
                          {keywordMatch.missing_keywords.length} missing
                          {firstMissingSection ? ` from ${firstMissingSection}` : ''}
                        </Text>
                      </View>
                    )}
                  </View>
                ) : (
                  <Text style={[styles.matchText, { color: palette.muted }]}>
                    Tap to check JD Keyword Match
                  </Text>
                )}
              </Pressable>
            )}

            {!!generateError && (
              <Text style={styles.errorBanner}>{generateError}</Text>
            )}

            <Button
              label={generating ? 'Generating Resume...' : 'Generate Resume'}
              disabled={loadingSource || !!sourceError || generating || selectedItemIds.length === 0}
              onPress={handleGenerate}
            />
          </View>
        }>
        <ResumeTopBar />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ResumeIllustration kind="checklist" />
          <ResumeIntro
            title="Select Information"
            subtitle="Choose sections and expand to pick specific items."
          />

          {loadingSource && (
            <View style={[styles.statusCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <ActivityIndicator size="small" color={palette.teal} />
              <Text style={[styles.statusText, { color: palette.muted }]}>
                Loading your profile records...
              </Text>
            </View>
          )}

          {!!sourceError && !loadingSource && (
            <View style={[styles.statusCard, { backgroundColor: palette.card, borderColor: '#FECACA' }]}>
              <Text style={[styles.statusText, { color: '#B32636', flex: 1 }]}>{sourceError}</Text>
              <Pressable onPress={() => void refreshSourceData()} style={[styles.retryBtn, { backgroundColor: palette.tile }]}>
                <Text style={[styles.retryText, { color: palette.teal }]}>Retry</Text>
              </Pressable>
            </View>
          )}

          {!loadingSource && sourceData && (
            <View style={styles.cards}>
              {PRIMARY_SECTIONS.map((section) => {
                const items = sourceData[section.key] ?? [];
                const selectedCount = items.filter((item) => selectedSet.has(item.id)).length;
                const checked = selectedCount > 0;
                const isExpanded = expanded === section.key;
                const summaryLine = buildSectionSummary(section.key, items);

                return (
                  <View
                    key={section.key}
                    style={[
                      styles.card,
                      {
                        backgroundColor: palette.card,
                        borderColor: isExpanded ? palette.teal : palette.border,
                        shadowColor: palette.ink,
                      },
                    ]}>
                    <View style={styles.cardRow}>
                      <CheckMark checked={checked} onPress={() => toggleSection(section.key)} />
                      <CategoryIcon icon={section.icon} />
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setExpanded(isExpanded ? null : section.key)}
                        style={styles.cardText}>
                        <View style={styles.titleRow}>
                          <Text style={[styles.cardTitle, { color: palette.ink }]}>{section.title}</Text>
                          {items.length > 0 && (
                            <View style={[styles.countBadge, { backgroundColor: palette.tile }]}>
                              <Text style={[styles.countBadgeText, { color: palette.teal }]}>
                                {selectedCount} selected
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text numberOfLines={2} style={[styles.cardPreview, { color: palette.muted }]}>
                          {summaryLine}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => setExpanded(isExpanded ? null : section.key)}
                        style={styles.expandButton}>
                        <Text style={[styles.chevron, { color: palette.muted }]}>
                          {isExpanded ? '\u2304' : '>'}
                        </Text>
                      </Pressable>
                    </View>

                    {isExpanded && (
                      <View style={[styles.details, { borderColor: palette.divider }]}>
                        {items.length === 0 ? (
                          <Text style={[styles.emptySectionText, { color: palette.muted }]}>
                            No saved records in this section yet.
                          </Text>
                        ) : (
                          items.map((item) => {
                            const itemChecked = selectedSet.has(item.id);
                            return (
                              <Pressable
                                key={item.id}
                                onPress={() => toggleItem(item.id)}
                                style={styles.itemRow}>
                                <CheckMark
                                  checked={itemChecked}
                                  onPress={() => toggleItem(item.id)}
                                />
                                <View style={styles.itemTextWrap}>
                                  <Text style={[styles.itemTitle, { color: palette.ink }]}>
                                    {item.title}
                                  </Text>
                                  {(!!item.subtitle || !!item.date_range) && (
                                    <Text style={[styles.itemMeta, { color: palette.muted }]}>
                                      {[item.subtitle, item.date_range].filter(Boolean).join(' • ')}
                                    </Text>
                                  )}
                                </View>
                              </Pressable>
                            );
                          })
                        )}
                      </View>
                    )}
                  </View>
                );
              })}

              {/* Compact + Certifications & Achievements row with (+ Add) */}
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: palette.card,
                    borderColor:
                      expanded === 'certifications_achievements' ? palette.teal : palette.border,
                    shadowColor: palette.ink,
                  },
                ]}>
                <View style={styles.compactCertRow}>
                  <Pressable
                    onPress={() =>
                      setExpanded(
                        expanded === 'certifications_achievements'
                          ? null
                          : 'certifications_achievements',
                      )
                    }
                    style={styles.compactCertLeft}>
                    <Text style={[styles.compactCertTitle, { color: palette.ink }]}>
                      + Certifications & Achievements
                    </Text>
                    {certItems.length > 0 && (
                      <Text style={[styles.compactCertCount, { color: palette.muted }]}>
                        {selectedCertCount}/{certItems.length} selected
                      </Text>
                    )}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setAddCertVisible(true)}
                    style={[styles.addChip, { backgroundColor: palette.tile }]}>
                    <Text style={[styles.addChipText, { color: palette.teal }]}>(+ Add)</Text>
                  </Pressable>
                </View>

                {expanded === 'certifications_achievements' && certItems.length > 0 && (
                  <View style={[styles.details, { borderColor: palette.divider, paddingLeft: 4 }]}>
                    {certItems.map((item) => (
                      <Pressable
                        key={item.id}
                        onPress={() => toggleItem(item.id)}
                        style={styles.itemRow}>
                        <CheckMark
                          checked={selectedSet.has(item.id)}
                          onPress={() => toggleItem(item.id)}
                        />
                        <View style={styles.itemTextWrap}>
                          <Text style={[styles.itemTitle, { color: palette.ink }]}>
                            {item.title}
                          </Text>
                          {(!!item.subtitle || !!item.date_range) && (
                            <Text style={[styles.itemMeta, { color: palette.muted }]}>
                              {[item.subtitle, item.date_range].filter(Boolean).join(' • ')}
                            </Text>
                          )}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            </View>
          )}
        </ScrollView>
      </ResumePage>

      <Modal
        transparent
        visible={addCertVisible}
        animationType="fade"
        onRequestClose={() => setAddCertVisible(false)}>
        <Pressable
          style={[styles.modalScrim, { backgroundColor: palette.scrim }]}
          onPress={() => setAddCertVisible(false)}>
          <Pressable
            onPress={() => undefined}
            style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <Text style={[styles.modalTitle, { color: palette.ink }]}>
              Add Certification / Achievement
            </Text>
            <TextInput
              value={certTitle}
              onChangeText={setCertTitle}
              placeholder="Title (e.g., AWS Cloud Practitioner)"
              placeholderTextColor={palette.muted}
              style={[styles.modalInput, { borderColor: palette.border, color: palette.ink }]}
            />
            <TextInput
              value={certIssuer}
              onChangeText={setCertIssuer}
              placeholder="Issuer or context (optional)"
              placeholderTextColor={palette.muted}
              style={[styles.modalInput, { borderColor: palette.border, color: palette.ink }]}
            />
            <TextInput
              value={certDate}
              onChangeText={setCertDate}
              placeholder="Year / Date (optional)"
              placeholderTextColor={palette.muted}
              style={[styles.modalInput, { borderColor: palette.border, color: palette.ink }]}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setAddCertVisible(false)}
                style={[styles.modalBtn, { borderColor: palette.border, borderWidth: 1 }]}>
                <Text style={[styles.modalBtnText, { color: palette.muted }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveCert}
                style={[styles.modalBtn, { backgroundColor: palette.teal }]}>
                <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>Add Item</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function buildSectionSummary(key: ResumeSectionKey, items: SourceItem[]): string {
  if (items.length === 0) return 'No saved records';
  if (key === 'skills') {
    return items.map((item) => item.title).slice(0, 6).join(', ');
  }
  return items
    .slice(0, 2)
    .map((item) => [item.title, item.date_range ? `(${item.date_range})` : ''].filter(Boolean).join(' '))
    .join(' • ');
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 8 },
  statusCard: {
    marginTop: 16,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  statusText: { fontSize: 13 },
  retryBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  retryText: { fontSize: 12, fontWeight: '700' },
  cards: { gap: 11, marginTop: 18 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
    shadowOpacity: 0.04,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardText: { flex: 1, minWidth: 0, paddingVertical: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3 },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  countBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  countBadgeText: { fontSize: 11, fontWeight: '700' },
  cardPreview: { fontSize: 12, lineHeight: 17 },
  expandButton: { width: 25, height: 38, alignItems: 'center', justifyContent: 'center' },
  chevron: { fontSize: 18, fontWeight: '600' },
  details: { borderTopWidth: 1, marginTop: 12, paddingTop: 10, paddingLeft: 10, gap: 10 },
  emptySectionText: { fontSize: 12, fontStyle: 'italic' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  itemTextWrap: { flex: 1 },
  itemTitle: { fontSize: 13, fontWeight: '600' },
  itemMeta: { fontSize: 11, marginTop: 2 },
  compactCertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  compactCertLeft: { flex: 1 },
  compactCertTitle: { fontSize: 13, fontWeight: '700' },
  compactCertCount: { fontSize: 11, marginTop: 2 },
  addChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  addChipText: { fontSize: 12, fontWeight: '700' },
  matchBar: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  matchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  matchText: { fontSize: 12, fontWeight: '700' },
  missingPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  missingPillText: { color: '#995600', fontSize: 11, fontWeight: '700' },
  errorBanner: { color: '#B32636', fontSize: 12, textAlign: 'center', fontWeight: '600' },
  modalScrim: { flex: 1, justifyContent: 'center', paddingHorizontal: 22 },
  modalCard: { borderRadius: 18, padding: 18, gap: 10 },
  modalTitle: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  modalInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  modalBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
  modalBtnText: { fontSize: 13, fontWeight: '700' },
});
