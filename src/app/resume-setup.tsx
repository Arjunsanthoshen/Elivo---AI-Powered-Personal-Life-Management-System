import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ResumeIllustration, ResumeIntro, ResumePage, ResumeTopBar, resumeColors } from '@/components/resume-ui';
import { resumeRoles } from '@/constants/resume';

const templates = ['Clean', 'Modern', 'Professional'] as const;
type Template = (typeof templates)[number];

export default function ResumeSetupScreen() {
  const [role, setRole] = useState(resumeRoles[0]);
  const [template, setTemplate] = useState<Template>('Clean');
  const [rolePickerVisible, setRolePickerVisible] = useState(false);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ResumePage footer={<View style={styles.footer}><Button label="Continue" onPress={() => router.push({ pathname: './select-information', params: { role, template } })} /></View>}>
        <ResumeTopBar backToDashboard />
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ResumeIllustration kind="document" />
          <ResumeIntro title="Build Your Resume" subtitle="Choose a role and a template to get started." />

          <Text style={styles.label}>Target Role</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Target role: ${role}`} onPress={() => setRolePickerVisible(true)} style={styles.roleField}>
            <View style={styles.briefcase}><Text style={styles.briefcaseText}>B</Text></View>
            <Text numberOfLines={1} style={styles.roleText}>{role}</Text>
            <Text style={styles.chevronDown}>v</Text>
          </Pressable>

          <Text style={[styles.label, styles.templateLabel]}>Choose a Template</Text>
          <View style={styles.templateRow}>
            {templates.map((item) => <TemplateCard key={item} name={item} selected={item === template} onPress={() => setTemplate(item)} />)}
          </View>
        </ScrollView>
      </ResumePage>

      <Modal transparent visible={rolePickerVisible} animationType="fade" onRequestClose={() => setRolePickerVisible(false)}>
        <Pressable style={styles.modalScrim} onPress={() => setRolePickerVisible(false)}>
          <View style={styles.roleSheet}>
            <Text style={styles.sheetTitle}>Choose a target role</Text>
            {resumeRoles.map((item) => <Pressable key={item} onPress={() => { setRole(item); setRolePickerVisible(false); }} style={styles.roleOption}>
              <Text style={styles.roleOptionText}>{item}</Text><Text style={styles.radio}>{item === role ? '\u25c9' : '\u25cb'}</Text>
            </Pressable>)}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function TemplateCard({ name, selected, onPress }: { name: Template; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={onPress} style={[styles.templateCard, selected && styles.templateSelected]}>
      {selected && <View style={styles.selectedBadge}><Text style={styles.badgeCheck}>\u2713</Text></View>}
      <View style={styles.paper}>
        {name === 'Professional' ? <View style={styles.twoColumn}><View style={styles.sideColumn}><View style={styles.mockAvatar} /><View style={styles.mockLine} /><View style={styles.mockLineShort} /></View><View style={styles.mainColumn}><View style={styles.mockTitle} /><View style={styles.mockLine} /><View style={styles.mockLine} /><View style={styles.mockLineShort} /></View></View> : <><View style={[styles.mockTitle, name === 'Modern' && styles.modernTitle]} /><View style={styles.mockLine} /><View style={styles.mockLine} /><View style={styles.mockLineShort} /><View style={styles.mockDivider} /><View style={styles.mockLine} /><View style={styles.mockLineShort} /></>}
      </View>
      <Text style={[styles.templateName, selected && styles.templateNameSelected]}>{name}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  scroll: { paddingHorizontal: 22, paddingBottom: 20 },
  footer: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 10 },
  label: { color: resumeColors.ink, fontSize: 14, fontWeight: '700', marginTop: 18, marginBottom: 8 },
  roleField: { minHeight: 54, borderWidth: 1, borderColor: '#D8E2E8', backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  briefcase: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E4F5F2' },
  briefcaseText: { color: resumeColors.teal, fontSize: 15, fontWeight: '800' },
  roleText: { flex: 1, color: resumeColors.ink, fontSize: 14, fontWeight: '600' },
  chevronDown: { color: '#64748B', fontSize: 17, fontWeight: '700' },
  templateLabel: { marginTop: 22 },
  templateRow: { flexDirection: 'row', gap: 10 },
  templateCard: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 14, backgroundColor: '#FFFFFF', padding: 8, alignItems: 'center', position: 'relative' },
  templateSelected: { borderColor: resumeColors.teal, borderWidth: 2, padding: 7 },
  paper: { width: '100%', aspectRatio: 0.74, backgroundColor: '#FFFFFF', borderColor: '#E5EAF0', borderWidth: 1, borderRadius: 5, padding: 8, gap: 6, overflow: 'hidden', justifyContent: 'center' },
  mockTitle: { width: '62%', height: 5, borderRadius: 3, backgroundColor: '#8ECBC3', marginBottom: 2 },
  modernTitle: { width: '82%', height: 8, backgroundColor: '#54ADA3' },
  mockLine: { height: 3, borderRadius: 2, width: '100%', backgroundColor: '#D8E3E7' },
  mockLineShort: { height: 3, borderRadius: 2, width: '68%', backgroundColor: '#D8E3E7' },
  mockDivider: { height: 1, backgroundColor: '#E3EAED', marginVertical: 2 },
  twoColumn: { flex: 1, flexDirection: 'row', gap: 5 },
  sideColumn: { width: '34%', backgroundColor: '#EAF5F4', padding: 4, gap: 4 },
  mainColumn: { flex: 1, paddingTop: 2, gap: 5 },
  mockAvatar: { width: 17, height: 17, borderRadius: 9, backgroundColor: '#9FD4CE', alignSelf: 'center', marginBottom: 3 },
  selectedBadge: { position: 'absolute', top: -7, right: -6, zIndex: 1, width: 23, height: 23, borderRadius: 12, backgroundColor: resumeColors.teal, alignItems: 'center', justifyContent: 'center' },
  badgeCheck: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  templateName: { color: '#64748B', fontSize: 12, fontWeight: '600', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 4, marginTop: 5 },
  templateNameSelected: { color: resumeColors.teal, backgroundColor: '#E2F5F2', fontWeight: '700' },
  modalScrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.35)' },
  roleSheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 22, paddingTop: 22, paddingBottom: 28 },
  sheetTitle: { color: resumeColors.ink, fontSize: 18, fontWeight: '700', marginBottom: 10 },
  roleOption: { minHeight: 50, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#E2E8F0', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roleOptionText: { color: resumeColors.ink, fontSize: 15 }, radio: { color: resumeColors.teal, fontSize: 20 },
});
