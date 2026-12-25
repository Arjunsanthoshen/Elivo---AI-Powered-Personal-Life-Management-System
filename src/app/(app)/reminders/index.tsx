import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { EmptyState } from '@/components/empty-state';
import { Icon, ModuleScreen, styles } from '@/components/module-screen';
import { dueCountdownLabel, formatDate, formatTime12Hour, groupReminders, reminderClock, today, type Reminder } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { shouldShowNotificationWarning } from '@/components/reminders/notifications';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function Reminders() {
  const {
    items,
    completed,
    setCompleted,
    toggleComplete,
    togglingIds,
    refresh,
    loading,
    error,
    notificationsEnabled,
    notificationPermission,
    notificationPermissionInfo,
    requestNotificationPermission,
    openNotificationSettings,
  } = useReminders();
  const [actionError, setActionError] = useState<string>();
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const theme = useTheme();
  const card = useCardStyle();
  const todayDay = today();
  const groups = groupReminders(items, completed, todayDay);
  const active = {
    backgroundColor: theme.button,
    ...(Platform.OS === 'web'
      ? { backgroundImage: theme.buttonGradient }
      : { experimental_backgroundImage: theme.buttonGradient }),
  };

  async function handleToggleComplete(item: Reminder) {
    setActionError(undefined);
    try {
      await toggleComplete(item);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update reminder. Try again.');
    }
  }

  return (
    <ModuleScreen
      hero="reminders"
      heroSize="compact"
      floatingAction={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add Reminder"
          onPress={() => router.push('/reminders/details')}
          style={({ pressed }) => [
            styles.center,
            {
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: theme.button,
              opacity: pressed ? 0.75 : 1,
            },
          ]}>
          <Icon name="plus" size={26} color="onButton" />
        </Pressable>
      }>
      {error && (
        <View style={{ gap: 8 }}>
          <ThemedText accessibilityRole="alert" themeColor="error">{error}</ThemedText>
          <Button label="Retry" variant="outline" onPress={() => void refresh()} />
        </View>
      )}
      {actionError && (
        <View style={[card, { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10 }]}>
          <ThemedText type="small" accessibilityRole="alert" themeColor="error" style={{ flex: 1 }}>
            {actionError}
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss error"
            onPress={() => setActionError(undefined)}
            style={{ padding: 4 }}>
            <Glyph ios="xmark" icon="close" size={16} color={theme.textSecondary} />
          </Pressable>
        </View>
      )}
      {shouldShowNotificationWarning(notificationsEnabled, notificationPermission) && items.some(item => !item.completed && item.timing !== 'None') && (
        <View style={[card, { padding: Spacing.three, gap: Spacing.two }]}>
          <ThemedText style={{ fontSize: 16, lineHeight: 22, fontWeight: '700' }}>
            {notificationPermissionInfo?.canAskAgain ? 'Notifications are disabled' : 'Turn on notifications'}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={[Typography.input, { lineHeight: 21 }]}>
            {notificationPermissionInfo?.canAskAgain
              ? 'Allow notifications so Elivo can alert you before upcoming reminders.'
              : 'Enable notifications in your device settings to get reminder alerts.'}
          </ThemedText>
          <Button
            label={notificationPermissionInfo?.canAskAgain ? 'Allow Notifications' : 'Open Settings'}
            variant="outline"
            onPress={() =>
              void (notificationPermissionInfo?.canAskAgain
                ? requestNotificationPermission()
                : openNotificationSettings())
            }
          />
        </View>
      )}
      <View
        style={{
          flexDirection: 'row',
          borderRadius: 24,
          backgroundColor: theme.summary,
          padding: 3,
          borderWidth: 1,
          borderColor: theme.divider,
        }}>
        {['Upcoming', 'Completed'].map((label, index) => {
          const selected = completed === (index === 1);
          return (
            <Pressable
              key={label}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setCompleted(index === 1)}
              style={[
                styles.center,
                { flex: 1, minHeight: 36, borderRadius: 20, padding: 4 },
                selected && active,
              ]}>
              <ThemedText
                type={selected ? 'smallBold' : 'small'}
                themeColor={selected ? 'onButton' : 'text'}>
                {label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      {groups.map(([label, rows]) => (
        <View key={label} style={{ borderRadius: card.borderRadius, backgroundColor: theme.summary }}>
          <View style={[styles.row, { justifyContent: 'space-between', paddingVertical: 5 }]}>
            <ThemedText type="smallBold" themeColor={label === 'Overdue' ? 'error' : 'text'}>
              {label}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              {rows.length} {rows.length === 1 ? 'item' : 'items'}
            </ThemedText>
          </View>
          <View style={card}>
            {rows.map((item, index) => {
              const busy = togglingIds.has(item.id);
              const clock = formatTime12Hour(reminderClock(item));
              return (
                <View
                  key={item.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    borderTopWidth: index ? 1 : 0,
                    borderColor: theme.divider,
                    paddingLeft: 6,
                  }}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel={completed ? `Reopen ${item.title}` : `Mark ${item.title} as complete`}
                    accessibilityState={{ checked: completed, busy, disabled: busy }}
                    disabled={busy}
                    hitSlop={4}
                    onPress={() => void handleToggleComplete(item)}
                    style={({ pressed }) => [
                      styles.center,
                      {
                        width: 44,
                        height: 44,
                        opacity: pressed ? 0.65 : 1,
                      },
                    ]}>
                    <View
                      style={[
                        styles.center,
                        {
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          borderWidth: 1.75,
                          borderColor: completed ? theme.button : theme.accent,
                          backgroundColor: completed ? theme.button : 'transparent',
                        },
                      ]}>
                      {busy ? (
                        <ActivityIndicator size="small" color={completed ? theme.onButton : theme.accent} />
                      ) : completed ? (
                        <Icon name="check" size={14} color="onButton" />
                      ) : null}
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={item.title}
                    onPress={() => router.push({ pathname: '/reminders/details', params: { id: item.id } })}
                    style={({ pressed }) => ({
                      flex: 1,
                      minWidth: 0,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingVertical: Spacing.two,
                      paddingLeft: 4,
                      paddingRight: 14,
                      minHeight: 56,
                      opacity: pressed ? 0.65 : 1,
                    })}>
                    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                      <ThemedText
                        numberOfLines={2}
                        style={[
                          styles.label,
                          completed && { textDecorationLine: 'line-through', opacity: 0.75 },
                        ]}>
                        {item.title}
                      </ThemedText>
                      <ThemedText
                        style={Typography.caption}
                        themeColor={!completed && item.due < todayDay ? 'error' : !completed && item.due === todayDay ? 'warning' : 'textSecondary'}>
                        {completed
                          ? `Due ${formatDate(item.due)}${clock ? ` · ${clock}` : ''}`
                          : `${dueCountdownLabel(item.due, todayDay)} · ${formatDate(item.due)}${clock ? ` · ${clock}` : ''}`}
                      </ThemedText>
                    </View>
                    <Icon name="next" size={16} color="textSecondary" />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      ))}
      {loading && !items.length && (
        <View style={[styles.center, { paddingVertical: 24 }]}>
          <ActivityIndicator color={theme.accent} accessibilityLabel="Loading reminders" />
        </View>
      )}
      {!loading && !groups.length && !error && (
        completed ? (
          <EmptyState
            ios="checkmark.circle"
            icon="check_circle"
            title="No completed reminders"
            description="Reminders you mark as completed will appear here."
            actionLabel="View Upcoming"
            onAction={() => setCompleted(false)}
          />
        ) : (
          <EmptyState
            ios="bell"
            icon="notifications_none"
            title="No upcoming reminders"
            description="Add a reminder or upload a document with a deadline to track important dates."
            actionLabel="Add Reminder"
            actionVariant="primary"
            onAction={() => router.push('/reminders/details')}
          />
        )
      )}
    </ModuleScreen>
  );
}
