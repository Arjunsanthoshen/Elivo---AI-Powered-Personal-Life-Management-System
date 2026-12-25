import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Keyboard, Pressable, TextInput, View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog } from '@/components/dashboard/controls';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { useVault } from '@/components/documents/vault';
import { Icon, ModuleScreen, styles } from '@/components/module-screen';
import { Calendar } from '@/components/reminders/calendar';
import { formatDate, newReminder, reminderClock, timings, today, type Reminder } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { shouldShowNotificationWarning } from '@/components/reminders/notifications';
import { ReminderTimePicker } from '@/components/reminders/time-picker';
import { openFile, Options, Row } from '@/components/reminders/ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useAppearance, useTheme } from '@/hooks/use-theme';

type Selector = 'date' | 'timing' | 'document';
export default function ReminderDetails() {
  const { id, review } = useLocalSearchParams<{ id?: string; review?: string }>();
  const {
    items,
    deadlines,
    save,
    remove,
    notificationsEnabled,
    notificationPermission,
    notificationPermissionInfo,
    requestNotificationPermission,
    openNotificationSettings,
  } = useReminders();
  const existing = items.find((item) => item.id === id);
  const deadline = deadlines.find((item) => item.id === id);
  const [draft, setDraft] = useState<Reminder>(() => {
    const base = existing ?? deadline ?? newReminder(today());
    const clock = reminderClock(base);
    return clock ? { ...base, time: clock } : base;
  });
  const timingTouched = useRef(false);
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
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [deleteError, setDeleteError] = useState<string>();
  async function submit() {
    if (!valid || saving || deleting) return;
    Keyboard.dismiss();
    setSaving(true); setSaveError(undefined);
    try { await save({ ...draft, reviewed: review === '1' || draft.reviewed }); }
    catch (err) { setSaveError(err instanceof Error ? err.message : 'Could not save reminder. Try again.'); return; }
    finally { setSaving(false); }
    if (review === '1' && router.canGoBack()) router.back();
    else router.dismissTo('/reminders');
  }
  async function confirmRemove() {
    if (!existing || deleting || saving) return;
    setDeleting(true); setDeleteError(undefined);
    try {
      await remove(existing);
      setConfirmDelete(false);
      router.dismissTo('/reminders');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete reminder. Try again.');
    } finally {
      setDeleting(false);
    }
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
      footer={<Button label={saving ? 'Saving…' : 'Save Reminder'} onPress={() => void submit()} disabled={!valid || saving || deleting} />}>
      {saveError && <ThemedText accessibilityRole="alert" themeColor="error">{saveError}</ThemedText>}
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
        <Row icon="date" label="Due Date & Time" expanded={selector === 'date'}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Due date: ${formatDate(draft.due)}`}
              accessibilityState={{ expanded: selector === 'date' }}
              disabled={saving || deleting}
              onPress={() => toggle('date')}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: 44,
                justifyContent: 'center',
                paddingHorizontal: 12,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: selector === 'date' ? theme.accent : theme.inputBorder,
                backgroundColor: theme.input,
              }}>
              <ThemedText style={styles.label}>{formatDate(draft.due)}</ThemedText>
            </Pressable>
            <ReminderTimePicker
              label="Reminder time"
              value={draft.time ?? ''}
              optional
              disabled={saving || deleting}
              onChange={(time) =>
                setDraft((previous) => ({
                  ...previous,
                  time,
                  ...(time && (previous.timing === 'None' || (!previous.persisted && !timingTouched.current && previous.timing === '1 day before due date'))
                    ? { timing: 'On due date' }
                    : {}),
                }))
              }
            />
          </View>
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
            {!draft.persisted && <Pressable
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
            </Pressable>}
            {draft.persisted && !file && <ThemedText themeColor="textSecondary">Linked document unavailable</ThemedText>}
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
            choose={(index) => {
              timingTouched.current = true;
              const nextTiming = timings[index];
              select(nextTiming === 'None' ? { timing: nextTiming, time: '' } : { timing: nextTiming });
            }}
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
        <>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: draft.completed }}
            disabled={saving || deleting}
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete Reminder"
            disabled={saving || deleting}
            onPress={() => { setDeleteError(undefined); setConfirmDelete(true); }}
            style={[styles.center, { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: theme.error }]}>
            <ThemedText type="smallBold" themeColor="error">Delete Reminder</ThemedText>
          </Pressable>
        </>
      )}
      {confirmDelete && existing && (
        <Dialog
          title="Delete Reminder?"
          cancel="Cancel"
          close={() => { if (!deleting) setConfirmDelete(false); }}>
          <ThemedText>Delete “{existing.title}”? This cannot be undone.</ThemedText>
          {deleteError && <ThemedText themeColor="error" accessibilityRole="alert">{deleteError}</ThemedText>}
          <Button label={deleting ? 'Deleting…' : 'Confirm Deletion'} disabled={deleting} onPress={() => void confirmRemove()} />
        </Dialog>
      )}
      <View style={{ gap: 8 }}>
        <ThemedText
          themeColor="textSecondary"
          style={shouldShowNotificationWarning(notificationsEnabled, notificationPermission) ? [Typography.input, { lineHeight: 21 }] : Typography.caption}>
          {!notificationsEnabled
            ? 'Reminders are synced to your account. Notifications are off in Settings.'
            : notificationPermission === 'denied'
              ? notificationPermissionInfo?.canAskAgain
                ? 'Reminders are synced to your account, but notifications remain disabled. Allow notifications to receive alerts.'
                : 'Enable notifications in your device settings to get reminder alerts.'
              : notificationPermission === 'granted'
                ? 'Reminders are synced to your account with local alerts enabled.'
                : 'Reminders are synced to your account. You will be asked for permission when saving a reminder that needs an alert.'}
        </ThemedText>
        {shouldShowNotificationWarning(notificationsEnabled, notificationPermission) && (
          <Button
            label={notificationPermissionInfo?.canAskAgain ? 'Allow Notifications' : 'Open Settings'}
            variant="outline"
            onPress={() =>
              void (notificationPermissionInfo?.canAskAgain
                ? requestNotificationPermission()
                : openNotificationSettings())
            }
          />
        )}
      </View>
    </ModuleScreen>
  );
}
