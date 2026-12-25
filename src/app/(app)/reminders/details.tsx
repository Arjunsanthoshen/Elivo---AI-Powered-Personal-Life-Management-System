import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, TextInput, View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { useVault } from '@/components/documents/vault';
import { Icon, ModuleScreen, styles } from '@/components/module-screen';
import { Calendar } from '@/components/reminders/calendar';
import { formatDate, newReminder, reminderClock, timings, today, type Reminder } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { shouldShowNotificationWarning } from '@/components/reminders/notifications';
import { ReminderTimePicker } from '@/components/reminders/time-picker';
import { openFile, Options, ReminderMenu, Row, type ReminderMenuAction } from '@/components/reminders/ui';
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
    toggleComplete,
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
  const submitLock = useRef(false);
  const [selector, setSelector] = useState<Selector | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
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
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [statusNotice, setStatusNotice] = useState<string>();
  const [deleteError, setDeleteError] = useState<string>();
  const busy = saving || togglingStatus || deleting;

  async function submit() {
    if (!valid || busy || submitLock.current) return;
    submitLock.current = true;
    Keyboard.dismiss();
    setSaving(true);
    setSaveError(undefined);
    setStatusNotice(undefined);
    try {
      await save({ ...draft, reviewed: review === '1' || draft.reviewed });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save reminder. Try again.');
      return;
    } finally {
      submitLock.current = false;
      setSaving(false);
    }
    if (review === '1' && router.canGoBack()) router.back();
    else router.dismissTo('/reminders');
  }

  async function handleToggleComplete() {
    if (!existing || busy) return;
    const prevCompleted = draft.completed;
    const nextCompleted = !existing.completed;
    setTogglingStatus(true);
    setSaveError(undefined);
    setStatusNotice(undefined);
    setDraft(previous => ({ ...previous, completed: nextCompleted }));
    try {
      await toggleComplete(existing);
      setStatusNotice(nextCompleted ? 'Marked as completed.' : 'Reminder reopened.');
    } catch (err) {
      setDraft(previous => ({ ...previous, completed: prevCompleted }));
      setSaveError(err instanceof Error ? err.message : 'Could not update reminder. Try again.');
    } finally {
      setTogglingStatus(false);
    }
  }

  function handleMenuSelect(action: ReminderMenuAction) {
    if (action === 'toggleComplete') {
      void handleToggleComplete();
    } else {
      setDeleteError(undefined);
      setConfirmDelete(true);
    }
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
  const headerRight = existing ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Reminder actions"
      accessibilityState={{ expanded: menuOpen, disabled: busy }}
      disabled={busy}
      onPress={() => { Keyboard.dismiss(); setMenuOpen(true); }}
      style={({ pressed }) => [
        styles.center,
        { width: 48, height: 48, borderRadius: 24 },
        (pressed || menuOpen) && { backgroundColor: theme.backgroundSelected },
        busy && { opacity: 0.5 },
      ]}>
      <View style={Platform.OS === 'ios' ? { transform: [{ rotate: '90deg' }] } : undefined}>
        <Glyph ios="ellipsis" icon="more_vert" size={24} color={theme.icon} />
      </View>
    </Pressable>
  ) : undefined;

  return (
    <ModuleScreen
      hero="details"
      heroSize="compact"
      headerRight={headerRight}
      floatingActionDisabled={!valid || busy}
      floatingAction={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saving ? 'Saving reminder' : 'Save reminder'}
          accessibilityState={{ disabled: !valid || busy, busy: saving }}
          disabled={!valid || busy}
          onPress={() => void submit()}
          style={({ pressed }) => [
            styles.center,
            {
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: theme.button,
              opacity: !valid || busy ? 0.45 : pressed ? 0.75 : 1,
            },
          ]}>
          {saving ? (
            <ActivityIndicator size="small" color={theme.onButton} />
          ) : (
            <Icon name="check" size={26} color="onButton" />
          )}
        </Pressable>
      }>
      {existing && draft.completed && (
        <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: theme.tile }}>
          <Icon name="check" size={14} color="accent" />
          <ThemedText style={[Typography.compact, { fontWeight: '700' }]} themeColor="accent">Completed</ThemedText>
        </View>
      )}
      {statusNotice && <ThemedText accessibilityLiveRegion="polite" type="small" themeColor="success">{statusNotice}</ThemedText>}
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
              disabled={busy}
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
              disabled={busy}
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
        <ReminderMenu
          visible={menuOpen}
          completed={draft.completed}
          disabled={busy}
          close={() => setMenuOpen(false)}
          select={handleMenuSelect}
        />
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
