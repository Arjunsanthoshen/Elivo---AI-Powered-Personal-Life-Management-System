import * as Print from 'expo-print';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useProfile } from '@/components/profile/provider';
import { ProfileStatus } from '@/components/profile/ui';

import { CategoryIcon, ResumeIntro, ResumePage, ResumeTopBar, useResumePalette } from '@/components/resume-ui';
import { buildResumeHtml, defaultResumeSections, getResumeSections, type ResumeSectionKey } from '@/constants/resume';

const paperColors = { teal: '#0D9488', ink: '#0F172A', muted: '#64748B' };

export default function ResumePreviewScreen() {
  const palette = useResumePalette();
  const { profile, education, retry } = useProfile();
  const resumeSections = getResumeSections(education.data);
  const name = profile.data?.name.trim() || '';
  const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('');
  const unavailable = !name || profile.loading || !!profile.error || education.loading || !!education.error;
  const params = useLocalSearchParams<{ role?: string; template?: string; sections?: string }>();
  const role = firstParam(params.role, 'Software Engineer Intern');
  const template = firstParam(params.template, 'Clean');
  const keys = firstParam(params.sections, defaultResumeSections.join(','))
    .split(',').filter((key): key is ResumeSectionKey => resumeSections.some((section) => section.key === key));
  const selected = resumeSections.filter((section) => keys.includes(section.key) && section.entries.length > 0);
  const [printing, setPrinting] = useState(false);

  async function exportPdf() {
    if (unavailable || printing) return;
    setPrinting(true);
    try {
      await Print.printAsync({ html: buildResumeHtml(name, role, selected) });
    } catch {
      Alert.alert('Could not open PDF export', 'Please try again in a moment.');
    } finally {
      setPrinting(false);
    }
  }

  const isModern = template === 'Modern';
  const isProfessional = template === 'Professional';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]} edges={['top', 'bottom']}>
      <ResumePage footer={<View style={[styles.footer, { backgroundColor: palette.background }]}>
        <Pressable accessibilityRole="button" disabled={printing || unavailable} onPress={exportPdf} style={({ pressed }) => [styles.exportButton, { backgroundColor: palette.card, borderColor: palette.teal }, pressed && styles.pressed, (printing || unavailable) && styles.disabled]}>
          {printing ? <ActivityIndicator color={palette.teal} size="small" /> : <Text style={[styles.downloadIcon, { color: palette.teal }]}>{String.fromCharCode(8595)}</Text>}
          <Text style={[styles.exportText, { color: palette.teal }]}>{printing ? 'Preparing PDF...' : 'Export PDF'}</Text>
        </Pressable>
      </View>}>
        <ResumeTopBar />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ResumeIntro title="Resume Preview" subtitle="Review your resume and export it as a PDF." />
          <ProfileStatus {...profile} retry={retry} />
          <ProfileStatus {...education} retry={retry} />
          {!profile.loading && !profile.error && !name && <Text style={[styles.templateCaption, { color: palette.muted }]}>Add your name in Personal Profile before exporting.</Text>}
          <View nativeID="resume-document" style={[styles.document, isModern && styles.modernDocument, isProfessional && styles.professionalDocument]}>
            <View style={[styles.cornerAccent, styles.cornerTop]} />
            <View style={[styles.cornerAccent, styles.cornerBottom]} />
            <View style={[styles.profile, isProfessional && styles.profileProfessional]}>
              {!!initials && <View style={styles.avatar}><Text style={styles.avatarText}>{initials}</Text></View>}
              <View style={styles.profileInfo}>
                <Text style={styles.name}>{name || 'Name not provided'}</Text>
                <Text style={styles.role}>{role}</Text>
                <View style={[styles.accentBar, isModern && styles.modernBar]} />
              </View>
            </View>

            {selected.map(section => <View key={section.key} style={styles.resumeSection}>
              <View style={styles.sectionHeading}>
                <CategoryIcon icon={section.icon} size={27} light />
                <Text style={styles.sectionTitle}>{section.title}</Text>
              </View>
              {section.entries.map((entry, index) => <View key={index} style={styles.educationRow}>
                <View style={styles.educationText}><Text style={styles.degree}>{entry.title}</Text>{!!entry.detail && <Text style={styles.institute}>{entry.detail}</Text>}</View>
                {!!entry.date && <Text style={styles.date}>{entry.date}</Text>}
              </View>)}
            </View>)}
            {!selected.length && !education.loading && !education.error && <Text style={styles.templateCaption}>No saved resume information selected.</Text>}
          </View>
          <Text style={[styles.templateCaption, { color: palette.muted }]}>{template} template</Text>
        </ScrollView>
      </ResumePage>
    </SafeAreaView>
  );
}

function firstParam(value: string | string[] | undefined, fallback: string) {
  return Array.isArray(value) ? value[0] ?? fallback : value ?? fallback;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 20, alignItems: 'center' },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 },
  document: { width: '100%', maxWidth: 440, backgroundColor: '#FFFFFF', borderRadius: 16, padding: 21, marginTop: 20, overflow: 'hidden', borderWidth: 1, borderColor: '#EDF2F4', shadowColor: '#0F172A', shadowOpacity: 0.08, shadowRadius: 15, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  modernDocument: { borderTopWidth: 4, borderTopColor: '#0D9488' },
  professionalDocument: { borderRadius: 4, borderLeftWidth: 5, borderLeftColor: '#0D9488' },
  cornerAccent: { position: 'absolute', width: 94, height: 94, backgroundColor: '#E6F6F2', opacity: 0.75, transform: [{ rotate: '45deg' }] },
  cornerTop: { top: -65, right: -62 }, cornerBottom: { bottom: -75, left: -73, width: 105, height: 105, opacity: 0.5 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingBottom: 18, borderBottomWidth: 1, borderColor: '#E8EFF2' },
  profileProfessional: { backgroundColor: '#F1F8F7', marginHorizontal: -21, marginTop: -21, padding: 21, marginBottom: 15 },
  avatar: { width: 58, height: 58, borderRadius: 30, backgroundColor: '#E2F1F4', alignItems: 'center', justifyContent: 'center' }, avatarText: { color: paperColors.teal, fontWeight: '700', fontSize: 20 }, profileInfo: { flex: 1 },
  name: { color: paperColors.ink, fontSize: 21, fontWeight: '800', letterSpacing: -0.4 }, role: { color: paperColors.muted, fontSize: 12, marginTop: 2 },
  accentBar: { width: 37, height: 4, borderRadius: 3, backgroundColor: paperColors.teal, marginTop: 9 }, modernBar: { width: 52 },
  resumeSection: { marginTop: 17 }, sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  sectionTitle: { color: paperColors.ink, fontSize: 14, fontWeight: '800', marginBottom: 7 },
  educationRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  educationText: { flex: 1 }, degree: { color: '#1E293B', fontSize: 11, fontWeight: '700', lineHeight: 16 }, institute: { color: '#64748B', fontSize: 10, lineHeight: 15, marginTop: 2 },
  date: { color: '#64748B', fontSize: 9, textAlign: 'right' },
  templateCaption: { color: '#94A3B8', fontSize: 11, marginTop: 10, marginBottom: 2 },
  exportButton: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center' },
  downloadIcon: { fontSize: 23, fontWeight: '700', marginTop: -4 }, exportText: { fontSize: 15, fontWeight: '700' }, pressed: { opacity: 0.7 }, disabled: { opacity: 0.65 },
});
