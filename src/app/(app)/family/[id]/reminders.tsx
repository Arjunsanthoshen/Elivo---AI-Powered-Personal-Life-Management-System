import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { EmptyState } from '@/components/empty-state';
import { useFamily } from '@/components/family/store';
import { FamilyHero, FamilyReminderCard, FamilyScreen, SimpleDetailModal } from '@/components/family/ui';
import { type FamilyReminder } from '@/components/family/data';
import { DocumentStatus } from '@/components/documents/ui';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';

export default function FamilyRemindersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, remindersByMember, remoteLoading, remoteError, refresh } = useFamily();
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const [selected, setSelected] = useState<FamilyReminder | null>(null);
  const member = getMember(id);
  if (!member) return <FamilyScreen back><DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />{!remoteLoading && !remoteError && <ThemedText style={Typography.heading}>Family member not found.</ThemedText>}</FamilyScreen>;
  const reminders = remindersByMember[member.id] ?? [];
  return (
    <FamilyScreen back>
      <FamilyHero title="Upcoming Reminders" subtitle={`${member.name}’s family reminders`} icon="▦" />
      <DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />
      {reminders.length ? reminders.map((reminder) => <FamilyReminderCard key={reminder.id} reminder={reminder} onPress={() => setSelected(reminder)} />) : !remoteLoading && !remoteError ? (
        <EmptyState
          ios="bell"
          icon="notifications_none"
          title="No upcoming reminders"
          description={`Important dates for ${member.name} will appear here once added.`}
          actionLabel="Add Important Date"
          actionVariant="primary"
          onAction={() => router.push({ pathname: '/family/[id]/dates', params: { id: member.id } })}
        />
      ) : null}
      <SimpleDetailModal visible={!!selected} title={selected?.title ?? ''} detail={selected ? `${selected.date}${selected.detail ? `\n${selected.detail}` : ''}` : ''} onClose={() => setSelected(null)} />
    </FamilyScreen>
  );
}
