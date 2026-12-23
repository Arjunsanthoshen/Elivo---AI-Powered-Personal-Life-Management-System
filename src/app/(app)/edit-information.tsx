import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog } from '@/components/dashboard/controls';
import { ModuleScreen } from '@/components/module-screen';
import { groups, validate, type Field } from '@/components/profile/fields';
import { useProfile } from '@/components/profile/provider';
import { PREDEFINED_SINGLETON_SET, type PredefinedSingletonField } from '@/components/profile/reconciliation';
import { type EducationValues, type ProfilePatch } from '@/components/profile/service';
import { DetectedReview } from '@/components/profile/detected-review';
import { FieldInput, ProfileHeading, ProfileStatus } from '@/components/profile/ui';
import { ThemedText } from '@/components/themed-text';
import { useCardStyle } from '@/hooks/use-card-style';
import { formatDisplayDate, parseDisplayDate } from '@/lib/date';

const isEditGroup = (group?: string): group is keyof typeof groups =>
  group === 'personal' || group === 'identity' || group === 'contact' || group === 'education';

export default function EditInformation() {
  const { group, itemId } = useLocalSearchParams<{ group?: string; itemId?: string }>();
  const { profile, education, singletons, retry } = useProfile();
  if (!isEditGroup(group)) return <DetectedReview />;
  const resource = group === 'education' ? education : profile;
  if (!resource.data) return (
    <ModuleScreen>
      <ProfileHeading />
      <ProfileStatus {...resource} retry={retry} />
    </ModuleScreen>
  );
  const entry = group === 'education' && itemId ? education.data?.find((item) => item.id === itemId) : undefined;
  if (group === 'education' && itemId && !entry) return (
    <ModuleScreen>
      <ProfileHeading />
      <ThemedText themeColor="error">This education entry is unavailable.</ThemedText>
    </ModuleScreen>
  );
  const initial: Partial<Record<Field, string>> = group === 'education'
    ? { degree: entry?.value ?? '', institution: entry?.organization ?? '', graduationDate: formatDisplayDate(entry?.end_date, entry?.end_date ?? '') }
    : group === 'identity'
      ? { ...singletons }
      : { ...profile.data!, ...singletons, birthDate: formatDisplayDate(profile.data!.birthDate, profile.data!.birthDate) };
  return <Editor key={`${group}:${itemId ?? ''}`} group={group} initial={initial} itemId={itemId} />;
}

function Editor({ group, initial, itemId }: {
  group: keyof typeof groups;
  initial: Partial<Record<Field, string>>;
  itemId?: string;
}) {
  const { email, save, saveEducation, saveSingletons, saving } = useProfile();
  const card = useCardStyle();
  const fields: readonly Field[] = groups[group];
  const [draft, setDraft] = useState<Partial<Record<Field, string>>>({});
  const [attempt, setAttempt] = useState(false);
  const [status, setStatus] = useState<'saved' | 'error'>();
  const value = (field: Field) => draft[field] ?? initial[field] ?? '';
  const issue = (field: Field) => validate(field, value(field), field === 'degree' || (field === 'name' && field in draft));

  async function submit() {
    Keyboard.dismiss();
    setAttempt(true);
    setStatus(undefined);
    if (saving || fields.some(issue)) return;
    const serialize = (field: Field, raw: string) => {
      const trimmed = raw.trim();
      if ((field === 'birthDate' || field === 'graduationDate') && trimmed) {
        return parseDisplayDate(trimmed) ?? trimmed;
      }
      return trimmed;
    };
    if (group === 'education') {
      const ok = await saveEducation({
        degree: value('degree'),
        institution: value('institution'),
        graduationDate: serialize('graduationDate', value('graduationDate')),
      } satisfies EducationValues, itemId);
      setStatus(ok ? 'saved' : 'error');
      return;
    }
    const changed = fields.filter((field) => field in draft && value(field).trim() !== (initial[field] ?? '').trim());
    const columnPatch: ProfilePatch = {};
    const singletonPatch: Partial<Record<PredefinedSingletonField, string>> = {};
    for (const field of changed) {
      if (PREDEFINED_SINGLETON_SET.has(field)) {
        singletonPatch[field as PredefinedSingletonField] = serialize(field, value(field));
      } else {
        columnPatch[field as keyof ProfilePatch] = serialize(field, value(field));
      }
    }
    let ok = true;
    if (Object.keys(columnPatch).length) ok = await save(columnPatch);
    if (ok && Object.keys(singletonPatch).length) ok = await saveSingletons(singletonPatch);
    setStatus(ok ? 'saved' : 'error');
  }
  const disabled = saving || status === 'saved';
  return (
    <ModuleScreen footer={<Button label={saving ? 'Saving…' : 'Save Changes'} disabled={disabled} onPress={submit} />}>
      <ProfileHeading />
      {group === 'contact' && (
        <View style={[card, { padding: 12, gap: 6 }]}>
          <FieldInput field="email" value={email} editable={false} change={() => {}} />
          <ThemedText type="small" themeColor="textSecondary">Email is managed by your sign-in account.</ThemedText>
        </View>
      )}
      {fields.map((field) => (
        <View key={field} style={[card, { padding: 12, gap: 8 }]}>
          <FieldInput field={field} value={value(field)} editable={!disabled}
            error={attempt ? issue(field) : undefined}
            change={(text) => setDraft((prev) => ({ ...prev, [field]: text }))} />
        </View>
      ))}
      {attempt && fields.some(issue) && (
        <ThemedText themeColor="error" accessibilityRole="alert">Check the highlighted fields before saving.</ThemedText>
      )}
      {status === 'error' && (
        <ThemedText themeColor="error" accessibilityRole="alert">Couldn’t confirm your changes were saved. Check your connection and try again.</ThemedText>
      )}
      {status === 'saved' && (
        <Dialog title="Profile saved" cancel="Done"
          close={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}>
          <ThemedText>Your Elivo profile is up to date.</ThemedText>
        </Dialog>
      )}
    </ModuleScreen>
  );
}
