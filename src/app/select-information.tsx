import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { CategoryIcon, CheckMark, ResumeIllustration, ResumeIntro, ResumePage, ResumeTopBar, resumeColors } from '@/components/resume-ui';
import { defaultResumeSections, resumeSections, type ResumeSectionKey } from '@/constants/resume';

export default function SelectInformationScreen() {
  const params = useLocalSearchParams<{ role?: string; template?: string }>();
  const [selected, setSelected] = useState<ResumeSectionKey[]>(defaultResumeSections);
  const [expanded, setExpanded] = useState<ResumeSectionKey | null>(null);
  const role = Array.isArray(params.role) ? params.role[0] : params.role ?? 'Software Engineer Intern';
  const template = Array.isArray(params.template) ? params.template[0] : params.template ?? 'Clean';
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  function toggle(key: ResumeSectionKey) {
    setSelected((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ResumePage footer={<View style={styles.footer}><Button label="Generate Resume" onPress={() => router.push({ pathname: './resume-preview', params: { role, template, sections: selected.join(',') } })} /></View>}>
        <ResumeTopBar />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ResumeIllustration kind="checklist" />
          <ResumeIntro title="Select Information" subtitle="Choose the sections and records to include in your resume." />
          <View style={styles.cards}>
            {resumeSections.map((section) => {
              const isExpanded = expanded === section.key;
              const checked = selectedSet.has(section.key);
              return (
                <View key={section.key} style={[styles.card, isExpanded && styles.cardExpanded]}>
                  <View style={styles.cardRow}>
                    <CheckMark checked={checked} onPress={() => toggle(section.key)} />
                    <CategoryIcon icon={section.icon} />
                    <Pressable accessibilityRole="button" accessibilityLabel={`${isExpanded ? 'Collapse' : 'Expand'} ${section.title}`} onPress={() => setExpanded(isExpanded ? null : section.key)} style={styles.cardText}>
                      <Text style={styles.cardTitle}>{section.title}</Text>
                      <Text numberOfLines={2} style={styles.cardPreview}>{section.preview}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={`${isExpanded ? 'Collapse' : 'Expand'} ${section.title}`} hitSlop={8} onPress={() => setExpanded(isExpanded ? null : section.key)} style={styles.expandButton}>
                      <Text style={styles.chevron}>{isExpanded ? '^' : '>'}</Text>
                    </Pressable>
                  </View>
                  {isExpanded && <View style={styles.details}>
                    {section.detail.map((line) => <View key={line} style={styles.detailRow}><View style={styles.detailDot} /><Text style={styles.detailText}>{line}</Text></View>)}
                    <Text style={styles.editHint}>Selected records appear in your resume preview.</Text>
                  </View>}
                </View>
              );
            })}
          </View>
        </ScrollView>
      </ResumePage>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  scroll: { paddingHorizontal: 20, paddingBottom: 20 },
  footer: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 10 },
  cards: { gap: 11, marginTop: 18 },
  card: { borderRadius: 16, backgroundColor: '#FFFFFF', borderColor: '#E2E8F0', borderWidth: 1, paddingHorizontal: 12, paddingVertical: 12, shadowColor: '#0F172A', shadowOpacity: 0.04, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  cardExpanded: { borderColor: '#B6DFDA' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardText: { flex: 1, minWidth: 0, paddingVertical: 2 },
  cardTitle: { color: resumeColors.ink, fontSize: 14, fontWeight: '700', marginBottom: 3 },
  cardPreview: { color: resumeColors.muted, fontSize: 12, lineHeight: 17 },
  expandButton: { width: 25, height: 38, alignItems: 'center', justifyContent: 'center' },
  chevron: { color: resumeColors.muted, fontSize: 20, fontWeight: '600' },
  details: { borderTopWidth: 1, borderColor: '#EDF2F5', marginTop: 12, paddingTop: 10, paddingLeft: 38, gap: 6 },
  detailRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  detailDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: resumeColors.teal, marginTop: 6 },
  detailText: { color: '#475569', fontSize: 12, lineHeight: 17, flex: 1 },
  editHint: { color: resumeColors.teal, fontSize: 11, marginTop: 3, fontWeight: '600' },
});
