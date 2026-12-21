import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button } from '@/components/button';
import { DocumentStatus } from '@/components/documents/ui';
import { formatFamilyDate } from '@/components/family/data';
import { useFamily } from '@/components/family/store';
import { CalendarModal, FamilyCard, FamilyDateRow, FamilyHero, FamilyScreen, FamilyTextField } from '@/components/family/ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function FamilyDatesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, datesForMember, addDate, remoteLoading, remoteError, refresh } = useFamily();
  const theme = useTheme();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [titleError, setTitleError] = useState('');
  const [dateError, setDateError] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  const member = getMember(id);
  if (!member) return <FamilyScreen back><DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />{!remoteLoading && !remoteError && <ThemedText style={Typography.heading}>Family member not found.</ThemedText>}</FamilyScreen>;
  const dates = [...datesForMember(member.id)].sort((a, b) => a.date.localeCompare(b.date));
  function saveDate() {
    setTitleError(title.trim() ? '' : 'Enter a name for this date.');
    setDateError(date ? '' : 'Choose a date to continue.');
    if (!title.trim() || !date) return;
    addDate(member!.id, title, date);
    setTitle('');
    setDate('');
    setTitleError('');
    setDateError('');
    setAdding(false);
    setSavedMessage('Important date added.');
  }
  return (
    <FamilyScreen back>
      <FamilyHero title="Important Dates" subtitle={`${member.name}’s birthdays and family events`} icon="▦" />
      {dates.length ? (
        <FamilyCard>
          {dates.map((item) => <FamilyDateRow key={item.id} title={item.title} date={item.date} />)}
        </FamilyCard>
      ) : (
        <View style={{ alignItems: 'center', padding: 24 }}><ThemedText themeColor="textSecondary">No important dates yet. Add a birthday, school event, or checkup.</ThemedText></View>
      )}
      {savedMessage ? <ThemedText accessibilityLiveRegion="polite" themeColor="success" style={{ textAlign: 'center' }}>{savedMessage}</ThemedText> : null}
      {!adding ? (
        <Button label="＋ Add Important Date" variant="outline" onPress={() => { setAdding(true); setSavedMessage(''); }} />
      ) : (
        <FamilyCard>
          <ThemedText style={Typography.button}>New important date</ThemedText>
          <FamilyTextField label="Event name" icon="♧" value={title} onChangeText={(value) => { setTitle(value); if (value.trim()) setTitleError(''); }} placeholder="Birthday, school event…" error={titleError} />
          <View style={{ gap: Spacing.one }}>
            <ThemedText style={{ ...Typography.caption, fontWeight: '600' }}>Date</ThemedText>
            <Pressable accessibilityRole="button" onPress={() => setCalendarOpen(true)} style={[styles.dateField, { borderColor: dateError ? theme.error : theme.inputBorder, backgroundColor: theme.input }]}>
              <ThemedText themeColor="accent" style={{ fontSize: 20 }}>▦</ThemedText>
              <ThemedText themeColor={date ? 'text' : 'placeholder'} style={{ flex: 1 }}>{date ? formatFamilyDate(date) : 'Select date'}</ThemedText>
              <ThemedText themeColor="textSecondary">⌄</ThemedText>
            </Pressable>
            {!!dateError && <ThemedText accessibilityRole="alert" themeColor="error" style={Typography.caption}>{dateError}</ThemedText>}
          </View>
          <Button label="Save Date" onPress={saveDate} />
          <Button label="Cancel" variant="outline" onPress={() => { setAdding(false); setTitleError(''); setDateError(''); }} />
        </FamilyCard>
      )}
      <CalendarModal visible={calendarOpen} value={date} onSelect={(value) => { setDate(value); setDateError(''); setCalendarOpen(false); }} onClose={() => setCalendarOpen(false)} />
    </FamilyScreen>
  );
}

const styles = {
  dateField: { minHeight: 52, flexDirection: 'row' as const, alignItems: 'center' as const, gap: Spacing.two, borderWidth: 1, borderRadius: 14, paddingHorizontal: Spacing.three },
};
