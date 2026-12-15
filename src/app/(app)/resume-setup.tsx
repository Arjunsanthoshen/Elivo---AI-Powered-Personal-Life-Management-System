import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ResumeIllustration, ResumeIntro, ResumePage, ResumeTopBar, useResumePalette } from '@/components/resume-ui';
import { resumeRoles } from '@/constants/resume';

const templates = ['Clean', 'Modern', 'Professional'] as const;
type Template = (typeof templates)[number];

export default function ResumeSetupScreen() {
  const palette = useResumePalette();
  const [role, setRole] = useState(resumeRoles[0]);
  const [template, setTemplate] = useState<Template>('Clean');
  const [rolePickerVisible, setRolePickerVisible] = useState(false);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]} edges={['top', 'bottom']}>
      <ResumePage footer={<View style={[styles.footer, { backgroundColor: palette.background }]}><Button label="Continue" onPress={() => router.push({ pathname: './select-information', params: { role, template } })} /></View>}>
        <ResumeTopBar backToDashboard />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ResumeIllustration kind="document" />
          <ResumeIntro title="Build Your Resume" subtitle="Choose a role and a template to get started." />

          <Text style={[styles.label, { color: palette.ink }]}>Target Role</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Target role: ${role}`} onPress={() => setRolePickerVisible(true)} style={[styles.roleField, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <View style={[styles.briefcase, { backgroundColor: palette.tile }]}><Text style={[styles.briefcaseText, { color: palette.teal }]}>B</Text></View>
            <Text numberOfLines={1} style={[styles.roleText, { color: palette.ink }]}>{role}</Text>
            <Text style={[styles.chevronDown, { color: palette.muted }]}>v</Text>
          </Pressable>

          <Text style={[styles.label, styles.templateLabel, { color: palette.ink }]}>Choose a Template</Text>
          <View style={styles.templateRow}>
            {templates.map((item) => <TemplateCard key={item} name={item} selected={item === template} onPress={() => setTemplate(item)} />)}
          </View>
        </ScrollView>
      </ResumePage>

      <Modal transparent visible={rolePickerVisible} animationType="fade" onRequestClose={() => setRolePickerVisible(false)}>
        <Pressable style={[styles.modalScrim, { backgroundColor: palette.scrim }]} onPress={() => setRolePickerVisible(false)}>
          <View style={[styles.roleSheet, { backgroundColor: palette.card }]}>
            <Text style={[styles.sheetTitle, { color: palette.ink }]}>Choose a target role</Text>
            {resumeRoles.map((item) => <Pressable key={item} onPress={() => { setRole(item); setRolePickerVisible(false); }} style={[styles.roleOption, { borderColor: palette.divider }]}>
              <Text style={[styles.roleOptionText, { color: palette.ink }]}>{item}</Text><Text style={[styles.radio, { color: palette.teal }]}>{item === role ? '\u25c9' : '\u25cb'}</Text>
            </Pressable>)}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function TemplateCard({ name, selected, onPress }: { name: Template; selected: boolean; onPress: () => void }) {
  const palette = useResumePalette();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={onPress} style={[styles.templateCard, { backgroundColor: palette.card, borderColor: selected ? palette.teal : palette.border }]}>
      {selected && <View style={[styles.selectedBadge, { backgroundColor: palette.teal }]}><Text style={styles.badgeCheck}>{String.fromCharCode(10003)}</Text></View>}
      <View style={[styles.paper, { backgroundColor: palette.card, borderColor: palette.divider }]}>
        {name === 'Professional' ? <View style={styles.twoColumn}><View style={[styles.sideColumn, { backgroundColor: palette.tile }]}><View style={[styles.mockAvatar, { backgroundColor: palette.accent }]} /><View style={[styles.mockLine, { backgroundColor: palette.divider }]} /><View style={[styles.mockLineShort, { backgroundColor: palette.divider }]} /></View><View style={styles.mainColumn}><View style={[styles.mockTitle, { backgroundColor: palette.accent }]} /><View style={[styles.mockLine, { backgroundColor: palette.divider }]} /><View style={[styles.mockLine, { backgroundColor: palette.divider }]} /><View style={[styles.mockLineShort, { backgroundColor: palette.divider }]} /></View></View> : <><View style={[styles.mockTitle, { backgroundColor: palette.accent }, name === 'Modern' && styles.modernTitle]} /><View style={[styles.mockLine, { backgroundColor: palette.divider }]} /><View style={[styles.mockLine, { backgroundColor: palette.divider }]} /><View style={[styles.mockLineShort, { backgroundColor: palette.divider }]} /><View style={[styles.mockDivider, { backgroundColor: palette.divider }]} /><View style={[styles.mockLine, { backgroundColor: palette.divider }]} /><View style={[styles.mockLineShort, { backgroundColor: palette.divider }]} /></>}
      </View>
      <Text style={[styles.templateName, { color: palette.muted }, selected && { color: palette.teal, backgroundColor: palette.tile }]}>{name}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { paddingHorizontal: 22, paddingBottom: 20 },
  footer: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 10 },
  label: { fontSize: 14, fontWeight: '700', marginTop: 18, marginBottom: 8 },
  roleField: { minHeight: 54, borderWidth: 1, borderColor: '#D8E2E8', backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  briefcase: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E4F5F2' },
  briefcaseText: { fontSize: 15, fontWeight: '800' },
  roleText: { flex: 1, fontSize: 14, fontWeight: '600' },
  chevronDown: { color: '#64748B', fontSize: 17, fontWeight: '700' },
  templateLabel: { marginTop: 22 },
  templateRow: { flexDirection: 'row', gap: 10 },
  templateCard: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 14, padding: 8, alignItems: 'center', position: 'relative' },
  paper: { width: '100%', aspectRatio: 0.74, borderWidth: 1, borderRadius: 5, padding: 8, gap: 6, overflow: 'hidden', justifyContent: 'center' },
  mockTitle: { width: '62%', height: 5, borderRadius: 3, marginBottom: 2 },
  modernTitle: { width: '82%', height: 8 },
  mockLine: { height: 3, borderRadius: 2, width: '100%' },
  mockLineShort: { height: 3, borderRadius: 2, width: '68%' },
  mockDivider: { height: 1, marginVertical: 2 },
  twoColumn: { flex: 1, flexDirection: 'row', gap: 5 },
  sideColumn: { width: '34%', padding: 4, gap: 4 },
  mainColumn: { flex: 1, paddingTop: 2, gap: 5 },
  mockAvatar: { width: 17, height: 17, borderRadius: 9, alignSelf: 'center', marginBottom: 3 },
  selectedBadge: { position: 'absolute', top: -7, right: -6, zIndex: 1, width: 23, height: 23, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  badgeCheck: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  templateName: { fontSize: 12, fontWeight: '600', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 4, marginTop: 5 },
  modalScrim: { flex: 1, justifyContent: 'flex-end' },
  roleSheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 22, paddingTop: 22, paddingBottom: 28 },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 10 },
  roleOption: { minHeight: 50, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roleOptionText: { fontSize: 15 }, radio: { fontSize: 20 },
});
