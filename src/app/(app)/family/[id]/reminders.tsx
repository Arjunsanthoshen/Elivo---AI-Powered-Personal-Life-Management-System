import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useFamily } from '@/components/family/store';
import { FamilyHero, FamilyReminderCard, FamilyScreen, SimpleDetailModal } from '@/components/family/ui';
import { type FamilyReminder } from '@/components/family/data';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';

export default function FamilyRemindersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, remindersByMember } = useFamily();
  const [selected, setSelected] = useState<FamilyReminder | null>(null);
  const member = getMember(id);
  if (!member) return <FamilyScreen back><ThemedText style={Typography.heading}>Family member not found.</ThemedText></FamilyScreen>;
  const reminders = remindersByMember[member.id] ?? [];
  return (
    <FamilyScreen back>
      <FamilyHero title="Upcoming Reminders" subtitle={`${member.name}’s family reminders`} icon="▦" />
      {reminders.length ? reminders.map((reminder) => <FamilyReminderCard key={reminder.id} reminder={reminder} onPress={() => setSelected(reminder)} />) : (
        <View style={{ alignItems: 'center', padding: 24 }}><ThemedText themeColor="textSecondary">No upcoming family reminders.</ThemedText></View>
      )}
      <ThemedText themeColor="textSecondary" style={{ ...Typography.caption, textAlign: 'center' }}>These are sample reminders for the family profile and are separate from your personal Reminders list.</ThemedText>
      <SimpleDetailModal visible={!!selected} title={selected?.title ?? ''} detail={selected ? `${selected.date}\nSample family reminder.` : ''} onClose={() => setSelected(null)} />
    </FamilyScreen>
  );
}
