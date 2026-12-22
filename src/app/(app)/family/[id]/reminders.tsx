import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useFamily } from '@/components/family/store';
import { FamilyHero, FamilyReminderCard, FamilyScreen, SimpleDetailModal } from '@/components/family/ui';
import { type FamilyReminder } from '@/components/family/data';
import { DocumentStatus } from '@/components/documents/ui';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';

export default function FamilyRemindersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, remindersByMember, remoteLoading, remoteError, refresh } = useFamily();
  const [selected, setSelected] = useState<FamilyReminder | null>(null);
  const member = getMember(id);
  if (!member) return <FamilyScreen back><DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />{!remoteLoading && !remoteError && <ThemedText style={Typography.heading}>Family member not found.</ThemedText>}</FamilyScreen>;
  const reminders = remindersByMember[member.id] ?? [];
  return (
    <FamilyScreen back>
      <FamilyHero title="Upcoming Reminders" subtitle={`${member.name}’s family reminders`} icon="▦" />
      <DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />
      {reminders.length ? reminders.map((reminder) => <FamilyReminderCard key={reminder.id} reminder={reminder} onPress={() => setSelected(reminder)} />) : !remoteLoading && !remoteError ? (
        <View style={{ alignItems: 'center', padding: 24 }}><ThemedText themeColor="textSecondary">No upcoming family reminders.</ThemedText></View>
      ) : null}
      <SimpleDetailModal visible={!!selected} title={selected?.title ?? ''} detail={selected ? `${selected.date}${selected.detail ? `\n${selected.detail}` : ''}` : ''} onClose={() => setSelected(null)} />
    </FamilyScreen>
  );
}
