import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { useFamily } from '@/components/family/store';
import { FamilyInfoCard, FamilyReminderCard, FamilyScreen, ProfileHeading, SimpleDetailModal } from '@/components/family/ui';
import { memberAge, type FamilyReminder } from '@/components/family/data';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function FamilyMemberOverviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, documentsByMember, remindersByMember } = useFamily();
  const theme = useTheme();
  const [reminder, setReminder] = useState<FamilyReminder | null>(null);
  const member = getMember(id);
  if (!member) {
    return <FamilyScreen back><ThemedText style={Typography.heading}>Family member not found.</ThemedText></FamilyScreen>;
  }
  const documents = documentsByMember[member.id] ?? [];
  const reminders = remindersByMember[member.id] ?? [];
  return (
    <FamilyScreen back>
      <ProfileHeading member={member} age={memberAge(member.birthday)} />
      <View style={{ gap: Spacing.two }}>
        <FamilyInfoCard icon="▤" title="Documents" subtitle={`${documents.length} items (${documents.length ? documents.map((document) => document.title.replace(/ Document| Certificate| Record| Summary/g, '')).join(', ') : 'None'})`} onPress={() => router.push({ pathname: '/family/[id]/documents', params: { id: member.id } })} />
        <FamilyInfoCard icon="♡" title="Health Records" subtitle="Growth, vaccinations, allergies" onPress={() => router.push({ pathname: '/family/[id]/health', params: { id: member.id } })} />
        <FamilyInfoCard icon="▦" title="Important Dates" subtitle="Birthday, school events, checkups" onPress={() => router.push({ pathname: '/family/[id]/dates', params: { id: member.id } })} />
      </View>
      <View style={styles.sectionHeading}>
        <ThemedText accessibilityRole="header" style={Typography.button}>Upcoming Reminders</ThemedText>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push({ pathname: '/family/[id]/reminders', params: { id: member.id } })}>
          <ThemedText themeColor="accent" style={Typography.link}>See All</ThemedText>
        </Pressable>
      </View>
      {reminders.slice(0, 2).map((item) => <FamilyReminderCard key={item.id} reminder={item} onPress={() => setReminder(item)} />)}
      {!reminders.length && <ThemedText themeColor="textSecondary">No upcoming family reminders.</ThemedText>}
      <ThemedText themeColor="textSecondary" style={[Typography.compact, { textAlign: 'center', color: theme.textSecondary }]}>Reminders shown here are sample family data.</ThemedText>
      <SimpleDetailModal visible={!!reminder} title={reminder?.title ?? ''} detail={reminder ? `${reminder.date}\nSample family reminder. No reminder was added to your personal Reminders module.` : ''} onClose={() => setReminder(null)} />
    </FamilyScreen>
  );
}

const styles = {
  sectionHeading: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, paddingHorizontal: 4, minHeight: 36, marginTop: 2 },
};
