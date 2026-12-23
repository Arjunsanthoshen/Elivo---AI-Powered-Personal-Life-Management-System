import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button } from '@/components/button';
import { formatFamilyDate, relationships } from '@/components/family/data';
import { useFamily } from '@/components/family/store';
import { CalendarModal, ChoiceModal, FamilyHero, FamilyScreen, FamilyTextField } from '@/components/family/ui';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function AddFamilyMemberScreen() {
  const { addMember } = useFamily();
  const theme = useTheme();
  const card = useCardStyle();
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [birthday, setBirthday] = useState('');
  const [nameError, setNameError] = useState('');
  const [relationshipError, setRelationshipError] = useState('');
  const [relationshipOpen, setRelationshipOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  async function submit() {
    if (saving) return;
    const cleanName = name.trim();
    setNameError(cleanName ? '' : 'Enter the member’s name.');
    setRelationshipError(relationship ? '' : 'Select a relationship.');
    if (!cleanName || !relationship) return;
    setSaving(true); setSaveError('');
    try {
      await addMember({ name: cleanName, relationship, ...(birthday ? { birthday } : {}) });
      router.replace('/family');
    } catch { setSaveError('Couldn’t save this family member. Check your connection and try again.'); }
    finally { setSaving(false); }
  }

  return (
    <FamilyScreen back>
      <FamilyHero title="Add Family Member" subtitle="Enter the member’s details below." icon="＋" />
      <View style={[card, { padding: Spacing.three, borderRadius: Controls.radius + 3, gap: Spacing.three }]}>
        <FamilyTextField label="Name *" icon="♙" value={name} onChangeText={(value) => { setName(value); if (value.trim()) setNameError(''); }} placeholder="Enter full name" error={nameError} />
        <View style={{ gap: Spacing.one }}>
          <ThemedText style={{ ...Typography.caption, fontWeight: '600' }}>Relationship *</ThemedText>
          <Pressable accessibilityRole="button" accessibilityLabel="Select relationship" accessibilityState={{ expanded: relationshipOpen }} onPress={() => setRelationshipOpen(true)} style={[styles.selectField, { borderColor: relationshipError ? theme.error : theme.inputBorder, backgroundColor: theme.input }]}>
            <ThemedText themeColor="accent" style={styles.selectIcon}>♧</ThemedText>
            <ThemedText themeColor={relationship ? 'text' : 'placeholder'} style={styles.selectText}>{relationship || 'Select relationship'}</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.selectArrow}>⌄</ThemedText>
          </Pressable>
          {!!relationshipError && <ThemedText accessibilityRole="alert" themeColor="error" style={Typography.caption}>{relationshipError}</ThemedText>}
        </View>
        <View style={{ gap: Spacing.one }}>
          <ThemedText style={{ ...Typography.caption, fontWeight: '600' }}>Birthday (Optional)</ThemedText>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose birthday" onPress={() => setCalendarOpen(true)} style={[styles.selectField, { borderColor: theme.inputBorder, backgroundColor: theme.input }]}>
            <ThemedText themeColor="accent" style={styles.selectIcon}>▦</ThemedText>
            <ThemedText themeColor={birthday ? 'text' : 'placeholder'} style={styles.selectText}>{birthday ? formatFamilyDate(birthday) : 'Select date'}</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.selectArrow}>⌄</ThemedText>
          </Pressable>
        </View>
      </View>
      {!!saveError && <ThemedText accessibilityRole="alert" themeColor="error">{saveError}</ThemedText>}
      <Button label={saving ? 'Saving…' : 'Save Member'} onPress={submit} disabled={saving} />
      <ChoiceModal visible={relationshipOpen} title="Select relationship" options={relationships} selected={relationship} onSelect={(value) => { setRelationship(value); setRelationshipError(''); setRelationshipOpen(false); }} onClose={() => setRelationshipOpen(false)} />
      <CalendarModal visible={calendarOpen} value={birthday} allowClear onSelect={(value) => { setBirthday(value); setCalendarOpen(false); }} onClose={() => setCalendarOpen(false)} />
    </FamilyScreen>
  );
}

const styles = {
  selectField: { minHeight: 52, flexDirection: 'row' as const, alignItems: 'center' as const, gap: Spacing.two, borderWidth: 1, borderRadius: Controls.radius, paddingHorizontal: Spacing.three },
  selectIcon: { fontSize: 20 },
  selectText: { ...Typography.body, flex: 1 },
  selectArrow: { fontSize: 20 },
};
