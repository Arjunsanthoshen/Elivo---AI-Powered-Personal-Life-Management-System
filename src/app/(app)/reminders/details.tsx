import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, TextInput, View } from 'react-native';
import { Button } from '@/components/button';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { useVault } from '@/components/documents/vault';
import { Icon, ModuleScreen, styles } from '@/components/module-screen';
import { Calendar } from '@/components/reminders/calendar';
import { formatDate, newReminder, timings, today, type Reminder } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { openFile, Options, Row } from '@/components/reminders/ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useAppearance, useTheme } from '@/hooks/use-theme';

type Selector = 'date' | 'timing' | 'document';
export default function ReminderDetails() {
  const { id, review } = useLocalSearchParams<{ id?: string; review?: string }>();
  const { items, deadlines, save } = useReminders();
  const existing = items.find((item) => item.id === id);
  const deadline = deadlines.find((item) => item.id === id);
  const [draft, setDraft] = useState(() => existing ?? deadline ?? newReminder(today()));
  const [selector, setSelector] = useState<Selector | null>(null);
  const theme = useTheme();
  const { scheme } = useAppearance();
  const card = useCardStyle();
  const { files } = useVault();
  const file = files.find(item => item.id === draft.document);
  const valid = !!draft.title.trim();
  function toggle(name: Selector) {
    Keyboard.dismiss();
    setSelector(selector === name ? null : name);
  }
  function select(change: Partial<Reminder>) {
    setDraft({ ...draft, ...change });
    setSelector(null);
  }
  function submit() {
    if (!valid) return;
    Keyboard.dismiss();
    save({ ...draft, reviewed: review === '1' || draft.reviewed });
    if (review === '1' && router.canGoBack()) router.back();
    else router.dismissTo('/reminders');
  }
  const inputProps = {
    keyboardAppearance: scheme,
    placeholderTextColor: theme.placeholder,
    selectionColor: theme.accent,
    onFocus: () => setSelector(null),
  };
  return (
    <ModuleScreen
      hero="details"
      footer={<Button label="Save Reminder" onPress={submit} disabled={!valid} />}>
      {review === '1' && deadline && (
        <ThemedText themeColor="textSecondary" style={Typography.caption}>
          {files.find(item => item.id === deadline.document)?.name ?? 'Linked document unavailable'} • Detected date: {formatDate(deadline.due)}
        </ThemedText>
      )}
      <View style={[card, { overflow: 'hidden' }]}>
        <Row icon={draft.icon} label="Title">
          <TextInput
            {...inputProps}
            accessibilityLabel="Title"
            placeholder="Enter reminder title"
            style={[
              Typography.input,
              { fontWeight: '700', color: theme.text, padding: 0, minHeight: 28 },
            ]}
            value={draft.title}
            onChangeText={(title) => setDraft({ ...draft, title })}
            returnKeyType="done"
          />
        </Row>
        <Row icon="date" label="Due Date" expanded={selector === 'date'} onPress={() => toggle('date')}>
          <ThemedText style={styles.label}>{formatDate(draft.due)}</ThemedText>
        </Row>
        {selector === 'date' && <Calendar value={draft.due} select={(due) => select({ due })} />}
        <Row icon="file" label="Linked Document">
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {file && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'Open ' + file.name}
                onPress={() => openFile(file.id)}
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: Spacing.two,
                  minHeight: 32,
                }}>
                <FileTypeIcon mimeType={file.mime_type} name={file.name} storagePath={file.storage_path} size={36} />
                <ThemedText style={[Typography.input, { flexShrink: 1 }]}>{file.name}</ThemedText>
                <Icon name="open" size={18} color="accent" />
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose linked document"
              accessibilityState={{ expanded: selector === 'document' }}
              onPress={() => toggle('document')}
              style={[styles.center, { minHeight: 32, minWidth: 36 }]}>
              {file ? (
                <Icon name="edit" color="accent" size={18} />
              ) : (
                <ThemedText type="smallBold" themeColor="accent">
                  Link a document
                </ThemedText>
              )}
            </Pressable>
          </View>
        </Row>
        {selector === 'document' && (
          <Options
            options={['None', ...files.map((f) => f.name)]}
            selected={file?.name ?? 'None'}
            choose={(index) => select({ document: files[index - 1]?.id })}
          />
        )}
        <Row
          icon="bell"
          label="Notification Timing"
          expanded={selector === 'timing'}
          onPress={() => toggle('timing')}>
          <ThemedText style={Typography.input}>{draft.timing}</ThemedText>
        </Row>
        {selector === 'timing' && (
          <Options
            options={timings}
            selected={draft.timing}
            choose={(index) => select({ timing: timings[index] })}
          />
        )}
        <Row icon="note" label="Notes (Optional)">
          <TextInput
            {...inputProps}
            accessibilityLabel="Notes"
            multiline
            textAlignVertical="top"
            placeholder="Add notes"
            value={draft.notes}
            onChangeText={(notes) => setDraft({ ...draft, notes })}
            style={[
              Typography.input,
              {
                color: theme.text,
                backgroundColor: theme.summary,
                borderColor: theme.divider,
                borderWidth: 1,
                borderRadius: 12,
                padding: 10,
                minHeight: 80,
                maxHeight: 160,
              },
            ]}
          />
        </Row>
      </View>
      {existing && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: draft.completed }}
          onPress={() => select({ completed: !draft.completed })}
          style={[styles.row, { minHeight: 44 }]}>
          <View
            style={[
              styles.center,
              {
                width: 24,
                height: 24,
                borderWidth: 1.5,
                borderColor: theme.accent,
                borderRadius: 7,
                backgroundColor: draft.completed ? theme.button : theme.card,
              },
            ]}>
            {draft.completed && <Icon name="check" size={18} color="onButton" />}
          </View>
          <ThemedText type="smallBold">Mark as completed</ThemedText>
        </Pressable>
      )}
      <ThemedText themeColor="textSecondary" style={Typography.caption}>
        Reminders are available for this session. Notifications are off.
      </ThemedText>
    </ModuleScreen>
  );
}
