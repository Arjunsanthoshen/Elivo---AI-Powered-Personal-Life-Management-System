import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { useFamily } from '@/components/family/store';
import { FamilyInfoCard, FamilyReminderCard, FamilyScreen, ProfileHeading, SimpleDetailModal } from '@/components/family/ui';
import { memberAge, type FamilyReminder } from '@/components/family/data';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { DocumentStatus } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { TrustedItems } from '@/components/profile/trusted-items';

export default function FamilyMemberOverviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, documentsForMember, healthForMember, remindersByMember, remoteLoading, remoteError, refresh } = useFamily();
  const { loading, error } = useVault();
  const [reminder, setReminder] = useState<FamilyReminder | null>(null);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const member = getMember(id);
  if (!member) {
    return <FamilyScreen back><DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />{!remoteLoading && !remoteError && <ThemedText style={Typography.heading}>Family member not found.</ThemedText>}</FamilyScreen>;
  }
  const documents = documentsForMember(member.id);
  const health = healthForMember(member.id);
  const count = (length: number) => loading ? 'Loading…' : error ? 'Unavailable' : `${length} ${length === 1 ? 'document' : 'documents'}`;
  const reminders = remindersByMember[member.id] ?? [];
  return (
    <FamilyScreen back>
      <ProfileHeading member={member} age={memberAge(member.birthday)} />
      <View style={{ gap: Spacing.two }}>
        <FamilyInfoCard icon="▤" title="Documents" subtitle={count(documents.length)} onPress={() => router.push({ pathname: '/family/[id]/documents', params: { id: member.id } })} />
        <FamilyInfoCard icon="♡" title="Health Records" subtitle={count(health.length)} onPress={() => router.push({ pathname: '/family/[id]/health', params: { id: member.id } })} />
        <FamilyInfoCard icon="▦" title="Important Dates" subtitle="Birthday, school events, checkups" onPress={() => router.push({ pathname: '/family/[id]/dates', params: { id: member.id } })} />
      </View>
      {/^[0-9a-f-]{36}$/i.test(member.id) && <TrustedItems familyId={member.id} />}
      <View style={styles.sectionHeading}>
        <ThemedText accessibilityRole="header" style={Typography.button}>Upcoming Reminders</ThemedText>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push({ pathname: '/family/[id]/reminders', params: { id: member.id } })}>
          <ThemedText themeColor="accent" style={Typography.link}>See All</ThemedText>
        </Pressable>
      </View>
      {reminders.slice(0, 2).map((item) => <FamilyReminderCard key={item.id} reminder={item} onPress={() => setReminder(item)} />)}
      <DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />
      {!remoteLoading && !remoteError && !reminders.length && (
        <EmptyState
          ios="calendar"
          icon="event"
          title="No upcoming reminders"
          description={`Add important dates for ${member.name} to track birthdays, events, or renewals.`}
          actionLabel="Add Important Date"
          onAction={() => router.push({ pathname: '/family/[id]/dates', params: { id: member.id } })}
        />
      )}
      <SimpleDetailModal visible={!!reminder} title={reminder?.title ?? ''} detail={reminder ? `${reminder.date}${reminder.detail ? `\n${reminder.detail}` : ''}` : ''} onClose={() => setReminder(null)} />
    </FamilyScreen>
  );
}

const styles = {
  sectionHeading: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, paddingHorizontal: 4, minHeight: 36, marginTop: 2 },
};
