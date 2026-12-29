import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useResume } from '@/components/resume/store';
import { DEFAULT_SECTION_ORDER, type ResumeContent, type ResumeSectionKey } from '@/components/resume/types';
import {
  ResumeIntro,
  ResumePage,
  ResumeTopBar,
  useResumePalette,
} from '@/components/resume-ui';

type EditableSection =
  | 'summary'
  | 'skills'
  | 'education'
  | 'internships'
  | 'projects';

export default function ResumePreviewScreen() {
  const palette = useResumePalette();
  const {
    currentVersion,
    savingEdit,
    updateCurrentContent,
    exportingFormat,
    exportResume,
  } = useResume();

  const [editingSection, setEditingSection] = useState<EditableSection | null>(null);
  const [draftText, setDraftText] = useState('');

  if (!currentVersion) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]} edges={['top', 'bottom']}>
        <ResumePage>
          <ResumeTopBar />
          <View style={styles.emptyWrap}>
            <Text style={[styles.emptyTitle, { color: palette.ink }]}>No resume generated yet</Text>
            <Text style={[styles.emptySub, { color: palette.muted }]}>
              Go back to Select Information and tap Generate Resume.
            </Text>
          </View>
        </ResumePage>
      </SafeAreaView>
    );
  }

  const {
    content,
    template_id: templateId,
    include_photo: includePhoto,
    version_label: versionLabel,
    target_role: targetRole,
    section_order: rawSectionOrder,
  } = currentVersion;
  const sectionOrder = rawSectionOrder?.length ? rawSectionOrder : DEFAULT_SECTION_ORDER;
  const isAtsSafe = templateId === 'ats_safe';
  const showPhoto = includePhoto && !isAtsSafe;

  const contactParts = [
    content.contact.email,
    content.contact.phone,
    content.contact.linkedin_url,
    content.contact.github_url,
    content.contact.location,
  ].filter(Boolean);

  const initials = (content.contact.full_name || 'Candidate')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  function openEditor(section: EditableSection) {
    if (section === 'summary') {
      setDraftText(content.summary);
    } else if (section === 'skills') {
      setDraftText(content.skills.join(', '));
    } else if (section === 'education') {
      setDraftText(
        content.education
          .map((e) => [e.degree, e.institution, e.date_range, e.details].filter(Boolean).join(' | '))
          .join('\n'),
      );
    } else if (section === 'internships') {
      setDraftText(
        content.internships
          .map((i) =>
            [`${i.role} | ${i.organization} | ${i.date_range}`, ...i.bullets.map((b) => `- ${b}`)].join('\n'),
          )
          .join('\n\n'),
      );
    } else if (section === 'projects') {
      setDraftText(
        content.projects
          .map((p) =>
            [`${p.name} | ${p.tech_stack} | ${p.date_range}`, ...p.bullets.map((b) => `- ${b}`)].join('\n'),
          )
          .join('\n\n'),
      );
    }
    setEditingSection(section);
  }

  async function saveEditor() {
    if (!editingSection) return;
    const next: ResumeContent = { ...content };

    if (editingSection === 'summary') {
      next.summary = draftText.trim();
    } else if (editingSection === 'skills') {
      next.skills = draftText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (editingSection === 'education') {
      next.education = draftText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [degree = '', institution = '', date_range = '', details = ''] = line
            .split('|')
            .map((p) => p.trim());
          return { degree, institution, date_range, details };
        });
    } else if (editingSection === 'internships') {
      next.internships = draftText
        .split(/\n\s*\n/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => {
          const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
          const [role = '', organization = '', date_range = ''] = (lines[0] ?? '')
            .split('|')
            .map((p) => p.trim());
          const bullets = lines.slice(1).map((l) => l.replace(/^[-•]\s*/, '').trim()).filter(Boolean);
          return { role, organization, date_range, bullets };
        });
    } else if (editingSection === 'projects') {
      next.projects = draftText
        .split(/\n\s*\n/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => {
          const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
          const [name = '', tech_stack = '', date_range = ''] = (lines[0] ?? '')
            .split('|')
            .map((p) => p.trim());
          const bullets = lines.slice(1).map((l) => l.replace(/^[-•]\s*/, '').trim()).filter(Boolean);
          return { name, tech_stack, date_range, bullets };
        });
    }

    const ok = await updateCurrentContent(next);
    if (ok) {
      setEditingSection(null);
    } else {
      Alert.alert('Save failed', 'Could not save your resume edits. Please try again.');
    }
  }

  async function handleExport(format: 'docx' | 'pdf') {
    if (exportingFormat) return;
    const res = await exportResume(format);
    if (res.ok) {
      Alert.alert(
        'Download Complete',
        res.filename ? `Saved to your device as ${res.filename}` : `Saved ${format.toUpperCase()} to your device.`,
      );
    } else {
      Alert.alert(
        res.cancelled ? 'Download Cancelled' : `Could not download ${format.toUpperCase()}`,
        res.error ?? 'Please try again.',
      );
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]} edges={['top', 'bottom']}>
      <ResumePage
        footer={
          <View style={[styles.footer, { backgroundColor: palette.background }]}>
            <View style={styles.exportRow}>
              <Pressable
                accessibilityRole="button"
                disabled={!!exportingFormat}
                onPress={() => void handleExport('docx')}
                style={({ pressed }) => [
                  styles.docxButton,
                  { backgroundColor: palette.card, borderColor: palette.teal },
                  pressed && styles.pressed,
                  !!exportingFormat && styles.disabled,
                ]}>
                {exportingFormat === 'docx' ? (
                  <ActivityIndicator color={palette.teal} size="small" />
                ) : (
                  <Text style={[styles.docxText, { color: palette.teal }]}>Download DOCX</Text>
                )}
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={!!exportingFormat}
                onPress={() => void handleExport('pdf')}
                style={({ pressed }) => [
                  styles.pdfButton,
                  { backgroundColor: '#0F766E' },
                  pressed && styles.pressed,
                  !!exportingFormat && styles.disabled,
                ]}>
                {exportingFormat === 'pdf' ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <>
                    <Text style={styles.pdfDownloadGlyph}>{'\u2193'}</Text>
                    <Text style={styles.pdfText}>Download PDF</Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        }>
        <ResumeTopBar
          rightChip={
            <View style={[styles.versionChip, { backgroundColor: palette.tile }]}>
              <Text numberOfLines={1} style={[styles.versionChipText, { color: palette.teal }]}>
                {versionLabel}
              </Text>
            </View>
          }
        />

        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ResumeIntro
            title="Resume Preview"
            subtitle="Tap any section to edit before exporting."
          />

          <View
            nativeID="resume-document"
            style={[
              styles.document,
              templateId === 'modern' && styles.modernDocument,
              templateId === 'professional' && styles.professionalDocument,
            ]}>
            <View style={styles.docHeader}>
              {showPhoto && !!initials && (
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials}</Text>
                </View>
              )}
              <View style={styles.headerTextWrap}>
                <Text style={styles.candidateName}>
                  {content.contact.full_name || 'Candidate Name'}
                </Text>
                <Text style={styles.candidateRole}>{targetRole}</Text>
                {contactParts.length > 0 && (
                  <Text style={styles.contactLine}>{contactParts.join(' | ')}</Text>
                )}
              </View>
            </View>

            {/* Summary (always stays at top below contact header) */}
            <SectionBlock title="Summary" onEdit={() => openEditor('summary')}>
              <Text style={styles.bodyText}>
                {content.summary || 'Tap the pencil icon to add a concise summary.'}
              </Text>
            </SectionBlock>

            {/* Reordered dynamic sections */}
            {sectionOrder.map((sectionKey: ResumeSectionKey) => {
              if (sectionKey === 'skills') {
                if (content.skills.length === 0) return null;
                return (
                  <SectionBlock key="skills" title="Skills" onEdit={() => openEditor('skills')}>
                    <Text style={styles.bodyText}>{content.skills.join(', ')}</Text>
                  </SectionBlock>
                );
              }
              if (sectionKey === 'education') {
                if (content.education.length === 0) return null;
                return (
                  <SectionBlock key="education" title="Education" onEdit={() => openEditor('education')}>
                    {content.education.map((edu, idx) => (
                      <View key={idx} style={styles.entryBlock}>
                        <View style={styles.entryRow}>
                          <Text style={styles.entryTitle}>{edu.degree}</Text>
                          {!!edu.date_range && <Text style={styles.entryDate}>{edu.date_range}</Text>}
                        </View>
                        {!!edu.institution && <Text style={styles.entrySub}>{edu.institution}</Text>}
                        {!!edu.details && <Text style={styles.bodyText}>{edu.details}</Text>}
                      </View>
                    ))}
                  </SectionBlock>
                );
              }
              if (sectionKey === 'internships') {
                if (content.internships.length === 0) return null;
                return (
                  <SectionBlock
                    key="internships"
                    title="Internships"
                    onEdit={() => openEditor('internships')}>
                    {content.internships.map((exp, idx) => (
                      <View key={idx} style={styles.entryBlock}>
                        <View style={styles.entryRow}>
                          <Text style={styles.entryTitle}>
                            {[exp.role, exp.organization].filter(Boolean).join(' — ')}
                          </Text>
                          {!!exp.date_range && <Text style={styles.entryDate}>{exp.date_range}</Text>}
                        </View>
                        {exp.bullets.map((bullet, bIdx) => (
                          <Text key={bIdx} style={styles.bulletText}>
                            {'• '}
                            {bullet}
                          </Text>
                        ))}
                      </View>
                    ))}
                  </SectionBlock>
                );
              }
              if (sectionKey === 'projects') {
                if (content.projects.length === 0) return null;
                return (
                  <SectionBlock key="projects" title="Projects" onEdit={() => openEditor('projects')}>
                    {content.projects.map((proj, idx) => (
                      <View key={idx} style={styles.entryBlock}>
                        <View style={styles.entryRow}>
                          <Text style={styles.entryTitle}>
                            {[proj.name, proj.tech_stack].filter(Boolean).join(' — ')}
                          </Text>
                          {!!proj.date_range && <Text style={styles.entryDate}>{proj.date_range}</Text>}
                        </View>
                        {proj.bullets.map((bullet, bIdx) => (
                          <Text key={bIdx} style={styles.bulletText}>
                            {'• '}
                            {bullet}
                          </Text>
                        ))}
                      </View>
                    ))}
                  </SectionBlock>
                );
              }
              if (sectionKey === 'certifications_achievements') {
                if (content.certifications_achievements.length === 0) return null;
                return (
                  <View key="certifications_achievements" style={styles.sectionBlock}>
                    <Text style={styles.sectionTitle}>Certifications & Achievements</Text>
                    {content.certifications_achievements.map((cert, idx) => (
                      <Text key={idx} style={styles.bulletText}>
                        {'• '}
                        {cert}
                      </Text>
                    ))}
                  </View>
                );
              }
              return null;
            })}
          </View>

          <View style={styles.disclaimerRow}>
            <Text style={styles.disclaimerIcon}>{'\u26A0'}</Text>
            <Text style={styles.disclaimerText}>
              Review AI-generated text & dates. Tip: add metrics to project bullets.
            </Text>
          </View>
        </ScrollView>
      </ResumePage>

      <Modal
        transparent
        visible={!!editingSection}
        animationType="fade"
        onRequestClose={() => setEditingSection(null)}>
        <Pressable
          style={[styles.modalScrim, { backgroundColor: palette.scrim }]}
          onPress={() => setEditingSection(null)}>
          <Pressable
            onPress={() => undefined}
            style={[styles.modalCard, { backgroundColor: palette.card }]}>
            <Text style={[styles.modalTitle, { color: palette.ink }]}>
              Edit {editingSection ? editingSection.charAt(0).toUpperCase() + editingSection.slice(1) : ''}
            </Text>
            <TextInput
              value={draftText}
              onChangeText={setDraftText}
              multiline
              textAlignVertical="top"
              style={[styles.modalInput, { borderColor: palette.border, color: palette.ink }]}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setEditingSection(null)}
                style={[styles.modalBtn, { borderColor: palette.border, borderWidth: 1 }]}>
                <Text style={[styles.modalBtnText, { color: palette.muted }]}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={savingEdit}
                onPress={() => void saveEditor()}
                style={[styles.modalBtn, { backgroundColor: palette.teal }]}>
                <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                  {savingEdit ? 'Saving...' : 'Save'}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function SectionBlock({
  title,
  onEdit,
  children,
}: {
  title: string;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.sectionBlock}>
      <Pressable onPress={onEdit} style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Text style={styles.editPencil}>{'\u270E'}</Text>
      </Pressable>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 24, alignItems: 'center' },
  footer: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 12 },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  emptySub: { fontSize: 13, textAlign: 'center' },
  versionChip: {
    maxWidth: 128,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  versionChipText: { fontSize: 11, fontWeight: '700' },
  document: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 20,
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  modernDocument: { borderTopWidth: 4, borderTopColor: '#0D9488' },
  professionalDocument: { borderLeftWidth: 4, borderLeftColor: '#0F766E' },
  docHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#E2F5F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#0D9488', fontWeight: '800', fontSize: 16 },
  headerTextWrap: { flex: 1 },
  candidateName: { color: '#0F172A', fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  candidateRole: { color: '#334155', fontSize: 12, fontWeight: '600', marginTop: 2 },
  contactLine: { color: '#475569', fontSize: 10.5, lineHeight: 15, marginTop: 4 },
  sectionBlock: {
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  sectionTitle: {
    color: '#0F172A',
    fontSize: 12.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  editPencil: { color: '#0D9488', fontSize: 13, fontWeight: '700' },
  bodyText: { color: '#1E293B', fontSize: 11.5, lineHeight: 16.5 },
  entryBlock: { marginTop: 6 },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  entryTitle: { color: '#0F172A', fontSize: 11.5, fontWeight: '700', flex: 1 },
  entryDate: { color: '#64748B', fontSize: 10.5 },
  entrySub: { color: '#475569', fontSize: 11, marginTop: 1 },
  bulletText: { color: '#1E293B', fontSize: 11, lineHeight: 16, marginTop: 2, paddingLeft: 4 },
  disclaimerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 8,
    maxWidth: 440,
  },
  disclaimerIcon: { color: '#D97706', fontSize: 13 },
  disclaimerText: { color: '#92400E', fontSize: 11.5, flex: 1, lineHeight: 16 },
  exportRow: { flexDirection: 'row', gap: 10 },
  docxButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docxText: { fontSize: 14, fontWeight: '700' },
  pdfButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 999,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfDownloadGlyph: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  pdfText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.6 },
  modalScrim: { flex: 1, justifyContent: 'center', paddingHorizontal: 20 },
  modalCard: { borderRadius: 18, padding: 18, gap: 12 },
  modalTitle: { fontSize: 16, fontWeight: '700' },
  modalInput: {
    minHeight: 140,
    maxHeight: 260,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    lineHeight: 19,
  },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  modalBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
  modalBtnText: { fontSize: 13, fontWeight: '700' },
});
