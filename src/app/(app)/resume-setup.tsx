import { router } from 'expo-router';
import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { useResume } from '@/components/resume/store';
import type { TemplateId } from '@/components/resume/types';
import {
  ResumeIllustration,
  ResumeIntro,
  ResumePage,
  ResumeTopBar,
  useResumePalette,
} from '@/components/resume-ui';
import { resumeRoles } from '@/constants/resume';

const TEMPLATES: { id: TemplateId; label: string; recommended?: boolean }[] = [
  { id: 'ats_safe', label: 'ATS-Safe', recommended: true },
  { id: 'modern', label: 'Modern' },
  { id: 'professional', label: 'Professional' },
];

export default function ResumeSetupScreen() {
  const palette = useResumePalette();
  const {
    targetRole,
    setTargetRole,
    jobDescription,
    setJobDescription,
    templateId,
    setTemplateId,
    includePhoto,
    setIncludePhoto,
    runKeywordMatch,
  } = useResume();
  const [rolePickerVisible, setRolePickerVisible] = useState(false);

  const isAtsSafe = templateId === 'ats_safe';

  function handleContinue() {
    if (jobDescription.trim()) {
      void runKeywordMatch();
    }
    router.push('./select-information');
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]} edges={['top', 'bottom']}>
      <ResumePage
        footer={
          <View style={[styles.footer, { backgroundColor: palette.background }]}>
            <Button label="Continue" onPress={handleContinue} />
          </View>
        }>
        <ResumeTopBar backToDashboard />
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <ResumeIllustration kind="document" />
          <ResumeIntro
            title="Build Your Resume"
            subtitle="Choose a role, template, and version."
          />

          <Text style={[styles.label, { color: palette.ink }]}>Target Role</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Target role: ${targetRole}`}
            onPress={() => setRolePickerVisible(true)}
            style={[
              styles.roleField,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            <View style={[styles.briefcaseBadge, { backgroundColor: palette.tile }]}>
              <View style={[styles.briefcaseHandle, { borderColor: palette.teal }]} />
              <View style={[styles.briefcaseBody, { backgroundColor: palette.teal }]} />
            </View>
            <Text numberOfLines={1} style={[styles.roleText, { color: palette.ink }]}>
              {targetRole}
            </Text>
            <Text style={[styles.chevronDown, { color: palette.muted }]}>{'\u25BE'}</Text>
          </Pressable>

          <Text style={[styles.label, { color: palette.ink }]}>Paste Job Description</Text>
          <TextInput
            value={jobDescription}
            onChangeText={setJobDescription}
            placeholder="Optional: paste job description to tailor & match keywords"
            placeholderTextColor={palette.muted}
            multiline
            textAlignVertical="top"
            style={[
              styles.jdInput,
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
                color: palette.ink,
              },
            ]}
          />

          <Text style={[styles.label, styles.templateLabel, { color: palette.ink }]}>
            Choose a Template
          </Text>
          <View style={styles.templateRow}>
            {TEMPLATES.map((item) => (
              <TemplateCard
                key={item.id}
                id={item.id}
                label={item.label}
                recommended={item.recommended}
                selected={item.id === templateId}
                onPress={() => setTemplateId(item.id)}
              />
            ))}
          </View>

          <View
            style={[
              styles.photoToggleCard,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            <View style={styles.photoToggleText}>
              <Text style={[styles.photoToggleTitle, { color: palette.ink }]}>
                Include Profile Photo
              </Text>
              <Text style={[styles.photoToggleHint, { color: palette.muted }]}>
                {isAtsSafe
                  ? 'Disabled for ATS-Safe single-column format'
                  : 'Adds your profile photo to the resume header'}
              </Text>
            </View>
            <Switch
              value={isAtsSafe ? false : includePhoto}
              onValueChange={setIncludePhoto}
              disabled={isAtsSafe}
              trackColor={{ false: '#CBD5E1', true: '#0D9488' }}
              thumbColor="#FFFFFF"
            />
          </View>
        </ScrollView>
      </ResumePage>

      <Modal
        transparent
        visible={rolePickerVisible}
        animationType="fade"
        onRequestClose={() => setRolePickerVisible(false)}>
        <Pressable
          style={[styles.modalScrim, { backgroundColor: palette.scrim }]}
          onPress={() => setRolePickerVisible(false)}>
          <View style={[styles.roleSheet, { backgroundColor: palette.card }]}>
            <Text style={[styles.sheetTitle, { color: palette.ink }]}>Choose a target role</Text>
            {resumeRoles.map((item) => (
              <Pressable
                key={item}
                onPress={() => {
                  setTargetRole(item);
                  setRolePickerVisible(false);
                }}
                style={[styles.roleOption, { borderColor: palette.divider }]}>
                <Text style={[styles.roleOptionText, { color: palette.ink }]}>{item}</Text>
                <Text style={[styles.radio, { color: palette.teal }]}>
                  {item === targetRole ? '\u25C9' : '\u25CB'}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function TemplateCard({
  id,
  label,
  recommended,
  selected,
  onPress,
}: {
  id: TemplateId;
  label: string;
  recommended?: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  const palette = useResumePalette();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.templateCard,
        {
          backgroundColor: palette.card,
          borderColor: selected ? palette.teal : palette.border,
          borderWidth: selected ? 1.5 : 1,
        },
      ]}>
      {selected && (
        <View style={[styles.selectedBadge, { backgroundColor: palette.teal }]}>
          <Text style={styles.badgeCheck}>{String.fromCharCode(10003)}</Text>
        </View>
      )}
      {recommended && (
        <View style={[styles.recommendedBadge, { backgroundColor: palette.tile }]}>
          <Text style={[styles.recommendedText, { color: palette.teal }]}>Recommended</Text>
        </View>
      )}
      <View
        style={[
          styles.paper,
          { backgroundColor: palette.card, borderColor: palette.divider },
          !recommended && styles.paperOffset,
        ]}>
        {id === 'professional' ? (
          <View style={styles.twoColumn}>
            <View style={[styles.sideColumn, { backgroundColor: palette.tile }]}>
              <View style={[styles.mockAvatar, { backgroundColor: palette.accent }]} />
              <View style={[styles.mockLine, { backgroundColor: palette.divider }]} />
              <View style={[styles.mockLineShort, { backgroundColor: palette.divider }]} />
            </View>
            <View style={styles.mainColumn}>
              <View style={[styles.mockTitle, { backgroundColor: palette.accent }]} />
              <View style={[styles.mockLine, { backgroundColor: palette.divider }]} />
              <View style={[styles.mockLine, { backgroundColor: palette.divider }]} />
              <View style={[styles.mockLineShort, { backgroundColor: palette.divider }]} />
            </View>
          </View>
        ) : (
          <>
            <View
              style={[
                styles.mockTitle,
                { backgroundColor: id === 'ats_safe' ? palette.ink : palette.accent },
                id === 'modern' && styles.modernTitle,
              ]}
            />
            <View style={[styles.mockLine, { backgroundColor: palette.divider }]} />
            <View style={[styles.mockLine, { backgroundColor: palette.divider }]} />
            <View style={[styles.mockLineShort, { backgroundColor: palette.divider }]} />
            <View style={[styles.mockDivider, { backgroundColor: palette.divider }]} />
            <View style={[styles.mockLine, { backgroundColor: palette.divider }]} />
            <View style={[styles.mockLineShort, { backgroundColor: palette.divider }]} />
          </>
        )}
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.templateName,
          { color: palette.muted },
          selected && { color: palette.teal, backgroundColor: palette.tile },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingBottom: 24 },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  label: { fontSize: 14, fontWeight: '700', marginTop: 16, marginBottom: 8 },
  roleField: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  briefcaseBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  briefcaseHandle: {
    width: 8,
    height: 3,
    borderTopWidth: 1.8,
    borderLeftWidth: 1.8,
    borderRightWidth: 1.8,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    marginBottom: -0.5,
  },
  briefcaseBody: {
    width: 15,
    height: 10,
    borderRadius: 2.5,
  },
  roleText: { flex: 1, fontSize: 14, fontWeight: '600' },
  chevronDown: { fontSize: 16, fontWeight: '700' },
  jdInput: {
    minHeight: 92,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 13,
    lineHeight: 19,
  },
  templateLabel: { marginTop: 18 },
  templateRow: { flexDirection: 'row', gap: 10 },
  templateCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 14,
    padding: 8,
    alignItems: 'center',
    position: 'relative',
  },
  recommendedBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 4,
  },
  recommendedText: { fontSize: 9, fontWeight: '700' },
  paper: {
    width: '100%',
    aspectRatio: 0.78,
    borderWidth: 1,
    borderRadius: 6,
    padding: 7,
    gap: 5,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  paperOffset: { marginTop: 18 },
  mockTitle: { width: '62%', height: 5, borderRadius: 3, marginBottom: 2 },
  modernTitle: { width: '82%', height: 7 },
  mockLine: { height: 3, borderRadius: 2, width: '100%' },
  mockLineShort: { height: 3, borderRadius: 2, width: '68%' },
  mockDivider: { height: 1, marginVertical: 2 },
  twoColumn: { flex: 1, flexDirection: 'row', gap: 4 },
  sideColumn: { width: '34%', padding: 4, gap: 4 },
  mainColumn: { flex: 1, paddingTop: 2, gap: 5 },
  mockAvatar: { width: 15, height: 15, borderRadius: 8, alignSelf: 'center', marginBottom: 2 },
  selectedBadge: {
    position: 'absolute',
    top: -7,
    right: -6,
    zIndex: 2,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeCheck: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  templateName: {
    fontSize: 12,
    fontWeight: '700',
    borderRadius: 8,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: 6,
  },
  photoToggleCard: {
    marginTop: 16,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  photoToggleText: { flex: 1 },
  photoToggleTitle: { fontSize: 14, fontWeight: '700' },
  photoToggleHint: { fontSize: 12, marginTop: 2 },
  modalScrim: { flex: 1, justifyContent: 'flex-end' },
  roleSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 28,
  },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 10 },
  roleOption: {
    minHeight: 50,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  roleOptionText: { fontSize: 15 },
  radio: { fontSize: 20 },
});
