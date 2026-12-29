import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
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

const SECTION_META: Record<ResumeSectionKey, { title: string; icon: string }> = {
  education: { title: 'Education', icon: '\u{1F393}' },
  skills: { title: 'Skills', icon: '</>' },
  projects: { title: 'Projects', icon: '\u25A4' },
  internships: { title: 'Internships', icon: '\u{1F4BC}' },
  certifications_achievements: {
    title: 'Certifications & Achievements',
    icon: '\u2605',
  },
};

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
    sectionOrder,
    setSectionOrder,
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
  const [draggingKey, setDraggingKey] = useState<ResumeSectionKey | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const cardHeights = useRef<Partial<Record<ResumeSectionKey, number>>>({});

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
    // Re-evaluate when JD or sourceData loads initially; manual refresh also available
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

  const handleCardLayout = useCallback((key: ResumeSectionKey, e: LayoutChangeEvent) => {
    cardHeights.current[key] = e.nativeEvent.layout.height + 11;
  }, []);

  const computeTargetIndex = useCallback(
    (fromIndex: number, translationY: number): number => {
      if (fromIndex < 0) return 0;
      let target = fromIndex;
      if (translationY > 0) {
        let remaining = translationY;
        for (let i = fromIndex + 1; i < sectionOrder.length; i += 1) {
          const h = cardHeights.current[sectionOrder[i]] ?? 78;
          if (remaining > h * 0.5) {
            remaining -= h;
            target = i;
          } else {
            break;
          }
        }
      } else if (translationY < 0) {
        let remaining = -translationY;
        for (let i = fromIndex - 1; i >= 0; i -= 1) {
          const h = cardHeights.current[sectionOrder[i]] ?? 78;
          if (remaining > h * 0.5) {
            remaining -= h;
            target = i;
          } else {
            break;
          }
        }
      }
      return target;
    },
    [sectionOrder],
  );

  const handleDragStart = useCallback(
    (key: ResumeSectionKey) => {
      setDraggingKey(key);
      setHoverIndex(sectionOrder.indexOf(key));
    },
    [sectionOrder],
  );

  const handleDragUpdate = useCallback(
    (key: ResumeSectionKey, translationY: number) => {
      const fromIndex = sectionOrder.indexOf(key);
      const nextIndex = computeTargetIndex(fromIndex, translationY);
      setHoverIndex((prev) => (prev === nextIndex ? prev : nextIndex));
    },
    [computeTargetIndex, sectionOrder],
  );

  const handleDragEnd = useCallback(
    (key: ResumeSectionKey, translationY: number) => {
      const fromIndex = sectionOrder.indexOf(key);
      const toIndex = computeTargetIndex(fromIndex, translationY);
      if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
        const next = [...sectionOrder];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        setSectionOrder(next);
      }
      setDraggingKey(null);
      setHoverIndex(null);
    },
    [computeTargetIndex, sectionOrder, setSectionOrder],
  );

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
        <ScrollView
          scrollEnabled={draggingKey === null}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}>
          <ResumeIllustration kind="checklist" />
          <ResumeIntro
            title="Select Information"
            subtitle="Choose sections and expand to pick specific items."
          />
          <Text style={[styles.reorderHint, { color: palette.muted }]}>
            Press and hold the drag handle to reorder sections.
          </Text>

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
              {sectionOrder.map((sectionKey, index) => {
                const meta = SECTION_META[sectionKey];
                const items = sourceData[sectionKey] ?? [];
                const selectedCount = items.filter((item) => selectedSet.has(item.id)).length;
                const checked = selectedCount > 0;
                const isExpanded = expanded === sectionKey;
                const isDropTarget =
                  draggingKey !== null &&
                  draggingKey !== sectionKey &&
                  hoverIndex === index;

                return (
                  <DraggableSectionCard
                    key={sectionKey}
                    sectionKey={sectionKey}
                    title={meta.title}
                    icon={meta.icon}
                    items={items}
                    selectedCount={selectedCount}
                    checked={checked}
                    isExpanded={isExpanded}
                    isDropTarget={isDropTarget}
                    selectedSet={selectedSet}
                    onLayout={(e) => handleCardLayout(sectionKey, e)}
                    onToggleSection={() => toggleSection(sectionKey)}
                    onToggleExpand={() => setExpanded(isExpanded ? null : sectionKey)}
                    onToggleItem={toggleItem}
                    onAddCert={
                      sectionKey === 'certifications_achievements'
                        ? () => setAddCertVisible(true)
                        : undefined
                    }
                    onDragStart={() => handleDragStart(sectionKey)}
                    onDragUpdate={(ty) => handleDragUpdate(sectionKey, ty)}
                    onDragEnd={(ty) => handleDragEnd(sectionKey, ty)}
                  />
                );
              })}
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

function DraggableSectionCard({
  sectionKey,
  title,
  icon,
  items,
  selectedCount,
  checked,
  isExpanded,
  isDropTarget,
  selectedSet,
  onLayout,
  onToggleSection,
  onToggleExpand,
  onToggleItem,
  onAddCert,
  onDragStart,
  onDragUpdate,
  onDragEnd,
}: {
  sectionKey: ResumeSectionKey;
  title: string;
  icon: string;
  items: SourceItem[];
  selectedCount: number;
  checked: boolean;
  isExpanded: boolean;
  isDropTarget: boolean;
  selectedSet: Set<string>;
  onLayout: (e: LayoutChangeEvent) => void;
  onToggleSection: () => void;
  onToggleExpand: () => void;
  onToggleItem: (id: string) => void;
  onAddCert?: () => void;
  onDragStart: () => void;
  onDragUpdate: (translationY: number) => void;
  onDragEnd: (translationY: number) => void;
}) {
  const palette = useResumePalette();
  const isDragging = useSharedValue(false);
  const dragY = useSharedValue(0);
  const [active, setActive] = useState(false);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(140)
        .runOnJS(true)
        .onStart(() => {
          isDragging.set(true);
          dragY.set(0);
          setActive(true);
          onDragStart();
        })
        .onUpdate((e) => {
          dragY.set(e.translationY);
          onDragUpdate(e.translationY);
        })
        .onEnd((e) => {
          const finalY = e.translationY;
          isDragging.set(false);
          dragY.set(0);
          setActive(false);
          onDragEnd(finalY);
        })
        .onFinalize((e, success) => {
          if (!success) {
            isDragging.set(false);
            dragY.set(0);
            setActive(false);
            onDragEnd(e.translationY);
          }
        }),
    [dragY, isDragging, onDragEnd, onDragStart, onDragUpdate],
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: isDragging.value ? dragY.value : 0 },
      { scale: withSpring(isDragging.value ? 1.02 : 1) },
    ],
    zIndex: isDragging.value ? 50 : 1,
  }));

  const isCert = sectionKey === 'certifications_achievements';
  const summaryLine = buildSectionSummary(sectionKey, items);

  return (
    <Animated.View
      onLayout={onLayout}
      style={[
        styles.card,
        {
          backgroundColor: palette.card,
          borderColor: active || isExpanded || isDropTarget ? palette.teal : palette.border,
          shadowColor: palette.ink,
        },
        active && styles.cardDragging,
        isDropTarget && styles.cardDropTarget,
        animatedStyle,
      ]}>
      <View style={styles.cardRow}>
        <CheckMark checked={checked} onPress={onToggleSection} />
        <CategoryIcon icon={icon} />
        <Pressable
          accessibilityRole="button"
          onPress={onToggleExpand}
          style={styles.cardText}>
          <View style={styles.titleRow}>
            <Text numberOfLines={1} style={[styles.cardTitle, { color: palette.ink }]}>
              {isCert ? `+ ${title}` : title}
            </Text>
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

        <View style={styles.rightControls}>
          {!!onAddCert && (
            <Pressable
              accessibilityRole="button"
              onPress={onAddCert}
              style={[styles.addChip, { backgroundColor: palette.tile }]}>
              <Text style={[styles.addChipText, { color: palette.teal }]}>(+ Add)</Text>
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            hitSlop={6}
            onPress={onToggleExpand}
            style={styles.expandButton}>
            <Text style={[styles.chevron, { color: palette.muted }]}>
              {isExpanded ? '\u2304' : '>'}
            </Text>
          </Pressable>

          <GestureDetector gesture={panGesture}>
            <View
              accessibilityRole="button"
              accessibilityLabel={`Hold and drag to reorder ${title}`}
              style={[
                styles.dragHandle,
                active && { backgroundColor: palette.tile },
              ]}>
              <View style={[styles.gripBar, { backgroundColor: active ? palette.teal : palette.muted }]} />
              <View style={[styles.gripBar, { backgroundColor: active ? palette.teal : palette.muted }]} />
              <View style={[styles.gripBar, { backgroundColor: active ? palette.teal : palette.muted }]} />
            </View>
          </GestureDetector>
        </View>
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
                  onPress={() => onToggleItem(item.id)}
                  style={styles.itemRow}>
                  <CheckMark
                    checked={itemChecked}
                    onPress={() => onToggleItem(item.id)}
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
    </Animated.View>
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
  scroll: { paddingHorizontal: 18, paddingBottom: 24 },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 8 },
  reorderHint: { fontSize: 12, textAlign: 'center', marginTop: 4 },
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
  cards: { gap: 11, marginTop: 16 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 12,
    shadowOpacity: 0.04,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  cardDragging: {
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  cardDropTarget: {
    borderStyle: 'dashed',
    borderWidth: 1.5,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardText: { flex: 1, minWidth: 0, paddingVertical: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 3 },
  cardTitle: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  countBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  countBadgeText: { fontSize: 10.5, fontWeight: '700' },
  cardPreview: { fontSize: 12, lineHeight: 17 },
  rightControls: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  expandButton: { width: 24, height: 40, alignItems: 'center', justifyContent: 'center' },
  chevron: { fontSize: 18, fontWeight: '600' },
  dragHandle: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  gripBar: {
    width: 18,
    height: 2,
    borderRadius: 2,
  },
  details: { borderTopWidth: 1, marginTop: 12, paddingTop: 10, paddingLeft: 10, gap: 10 },
  emptySectionText: { fontSize: 12, fontStyle: 'italic' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  itemTextWrap: { flex: 1 },
  itemTitle: { fontSize: 13, fontWeight: '600' },
  itemMeta: { fontSize: 11, marginTop: 2 },
  addChip: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 999 },
  addChipText: { fontSize: 11, fontWeight: '700' },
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
