import * as Print from 'expo-print';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';

import { CategoryIcon, ResumeIntro, ResumePage, ResumeTopBar, useResumePalette } from '@/components/resume-ui';
import { defaultResumeSections, resumeSections, type ResumeSectionKey } from '@/constants/resume';

const summary = 'Computer science student with hands-on experience building web applications and a strong interest in software development and product building.';
const paperColors = { teal: '#0D9488', ink: '#0F172A', muted: '#64748B' };

export default function ResumePreviewScreen() {
  const palette = useResumePalette();
  const params = useLocalSearchParams<{ role?: string; template?: string; sections?: string }>();
  const role = firstParam(params.role, 'Software Engineer Intern');
  const template = firstParam(params.template, 'Clean');
  const keys = firstParam(params.sections, defaultResumeSections.join(','))
    .split(',').filter((key): key is ResumeSectionKey => resumeSections.some((section) => section.key === key));
  const selected = resumeSections.filter((section) => keys.includes(section.key));
  const [printing, setPrinting] = useState(false);

  async function exportPdf() {
    setPrinting(true);
    try {
      await Print.printAsync({ html: buildResumeHtml(role, selected) });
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
        <Pressable accessibilityRole="button" disabled={printing} onPress={exportPdf} style={({ pressed }) => [styles.exportButton, { backgroundColor: palette.card, borderColor: palette.teal }, pressed && styles.pressed, printing && styles.disabled]}>
          {printing ? <ActivityIndicator color={palette.teal} size="small" /> : <Text style={[styles.downloadIcon, { color: palette.teal }]}>{String.fromCharCode(8595)}</Text>}
          <Text style={[styles.exportText, { color: palette.teal }]}>{printing ? 'Preparing PDF...' : 'Export PDF'}</Text>
        </Pressable>
      </View>}>
        <ResumeTopBar />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ResumeIntro title="Resume Preview" subtitle="Review your resume and export it as a PDF." />
          <View nativeID="resume-document" style={[styles.document, isModern && styles.modernDocument, isProfessional && styles.professionalDocument]}>
            <View style={[styles.cornerAccent, styles.cornerTop]} />
            <View style={[styles.cornerAccent, styles.cornerBottom]} />
            <View style={[styles.profile, isProfessional && styles.profileProfessional]}>
              <Image source={require('@/assets/images/dashboard/avatar.png')} style={styles.avatar} contentFit="contain" />
              <View style={styles.profileInfo}>
                <Text style={styles.name}>Anika Rao</Text>
                <Text style={styles.role}>{role}</Text>
                <View style={[styles.accentBar, isModern && styles.modernBar]} />
              </View>
            </View>

            <View style={styles.resumeSection}>
              <Text style={styles.sectionTitle}>Summary</Text>
              <Text style={styles.summary}>{summary}</Text>
            </View>

            {selected.map((section) => <View key={section.key} style={styles.resumeSection}>
              <View style={styles.sectionHeading}>
                <CategoryIcon icon={section.icon} size={27} light />
                <Text style={styles.sectionTitle}>{section.title}</Text>
              </View>
              {section.key === 'education' && <View style={styles.educationRow}>
                <View style={styles.educationText}><Text style={styles.degree}>B.Tech in Computer Science</Text><Text style={styles.institute}>Rivermere Institute</Text></View>
                <Text style={styles.date}>2021 - 2025</Text>
              </View>}
              {section.key === 'skills' && <View style={styles.skillWrap}>{['Python', 'JavaScript', 'React', 'SQL'].map((skill) => <Text key={skill} style={styles.skillChip}>{skill}</Text>)}</View>}
              {section.key === 'projects' && <View style={styles.projectList}>
                <Project title="CampusHub" description="Built a campus community hub for discovering events and connecting student groups." />
                <Project title="TaskFlow" description="Created a task planning app that helps student teams organize and track their work." />
              </View>}
              {section.key === 'internships' && <View><Text style={styles.degree}>Software Intern at Cloudify</Text><Text style={styles.institute}>Summer 2024</Text><Text style={styles.internDescription}>Contributed to web product features and collaborated with the engineering team.</Text></View>}
            </View>)}
          </View>
          <Text style={[styles.templateCaption, { color: palette.muted }]}>{template} template</Text>
        </ScrollView>
      </ResumePage>
    </SafeAreaView>
  );
}

function Project({ title, description }: { title: string; description: string }) {
  return <View style={styles.project}>
    <View style={styles.projectDot} />
    <View style={styles.projectCopy}><Text style={styles.projectTitle}>{title}</Text><Text style={styles.projectDescription}>{description}</Text></View>
  </View>;
}

function firstParam(value: string | string[] | undefined, fallback: string) {
  return Array.isArray(value) ? value[0] ?? fallback : value ?? fallback;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

function buildResumeHtml(role: string, sections: typeof resumeSections) {
  const sectionHtml = sections.map((section) => {
    if (section.key === 'education') return '<section><h2>Education</h2><p><strong>B.Tech in Computer Science</strong><br>Rivermere Institute <span class="date">2021 - 2025</span></p></section>';
    if (section.key === 'skills') return '<section><h2>Skills</h2><p>Python &nbsp; JavaScript &nbsp; React &nbsp; SQL</p></section>';
    if (section.key === 'projects') return '<section><h2>Projects</h2><p><strong>CampusHub</strong><br>Built a campus community hub for discovering events and connecting student groups.</p><p><strong>TaskFlow</strong><br>Created a task planning app for student teams.</p></section>';
    return '<section><h2>Internships</h2><p><strong>Software Intern at Cloudify</strong><br>Summer 2024</p></section>';
  }).join('');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    @page { size: A4; margin: 18mm; } body { font-family: Arial, sans-serif; color: #0f172a; font-size: 11pt; line-height: 1.5; }
    header { border-bottom: 3px solid #0d9488; padding-bottom: 12px; margin-bottom: 22px; } h1 { font-size: 24pt; margin: 0; } .role { color: #64748b; }
    h2 { font-size: 13pt; margin: 20px 0 6px; } p { margin: 4px 0 10px; color: #334155; } .date { float: right; color: #64748b; }
  </style></head><body><header><h1>Anika Rao</h1><div class="role">${escapeHtml(role)}</div></header>
  <section><h2>Summary</h2><p>${summary}</p></section>${sectionHtml}</body></html>`;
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
  avatar: { width: 58, height: 58, borderRadius: 30, backgroundColor: '#E2F1F4' }, profileInfo: { flex: 1 },
  name: { color: paperColors.ink, fontSize: 21, fontWeight: '800', letterSpacing: -0.4 }, role: { color: paperColors.muted, fontSize: 12, marginTop: 2 },
  accentBar: { width: 37, height: 4, borderRadius: 3, backgroundColor: paperColors.teal, marginTop: 9 }, modernBar: { width: 52 },
  resumeSection: { marginTop: 17 }, sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  sectionTitle: { color: paperColors.ink, fontSize: 14, fontWeight: '800', marginBottom: 7 },
  summary: { color: '#475569', fontSize: 11, lineHeight: 17 },
  educationRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  educationText: { flex: 1 }, degree: { color: '#1E293B', fontSize: 11, fontWeight: '700', lineHeight: 16 }, institute: { color: '#64748B', fontSize: 10, lineHeight: 15, marginTop: 2 },
  date: { color: '#64748B', fontSize: 9, textAlign: 'right' },
  skillWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }, skillChip: { color: '#0F766E', fontSize: 10, fontWeight: '600', backgroundColor: '#E8F6F3', borderRadius: 10, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 4 },
  projectList: { gap: 10 }, project: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, projectDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: paperColors.teal, marginTop: 5 },
  projectCopy: { flex: 1 }, projectTitle: { color: '#1E293B', fontSize: 11, fontWeight: '800', marginBottom: 2 }, projectDescription: { color: '#64748B', fontSize: 10, lineHeight: 15 },
  internDescription: { color: '#64748B', fontSize: 10, lineHeight: 15, marginTop: 5 },
  templateCaption: { color: '#94A3B8', fontSize: 11, marginTop: 10, marginBottom: 2 },
  exportButton: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center' },
  downloadIcon: { fontSize: 23, fontWeight: '700', marginTop: -4 }, exportText: { fontSize: 15, fontWeight: '700' }, pressed: { opacity: 0.7 }, disabled: { opacity: 0.65 },
});
