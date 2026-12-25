import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { Icon, icons, ModuleScreen, styles } from '@/components/module-screen';
import { dueCountdownLabel, formatDate, groupReminders, reminderClock, today } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { shouldShowNotificationWarning } from '@/components/reminders/notifications';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const shortcuts = [
  { label: 'Detected Deadlines', icon: 'date', route: '/reminders/deadlines' },
  { label: 'Consistency Check', icon: 'review', route: '/reminders/consistency' },
] as const;

export default function Reminders() {
  const {
    items,
    completed,
    setCompleted,
    refresh,
    loading,
    error,
    notificationsEnabled,
    notificationPermission,
    notificationPermissionInfo,
    requestNotificationPermission,
    openNotificationSettings,
  } = useReminders();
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
  return (
    <ModuleScreen
      hero="reminders"
      footer={
        <Button
          label="Add Reminder"
          icon={icons.add}
          tintIcon
          onPress={() => router.push('/reminders/details')}
        />
      }>
      {error && (
        <View style={{ gap: 8 }}>
          <ThemedText accessibilityRole="alert" themeColor="error">{error}</ThemedText>
          <Button label="Retry" variant="outline" onPress={() => void refresh()} />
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
          borderRadius: 26,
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
                { flex: 1, minHeight: 38, borderRadius: 22, padding: 4 },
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
          <View style={[styles.row, { justifyContent: 'space-between', paddingVertical: 6 }]}>
            <ThemedText type="smallBold" themeColor={label === 'Overdue' ? 'error' : 'text'}>
              {label}
            </ThemedText>
            <ThemedText style={Typography.caption}>
              {rows.length} {rows.length === 1 ? 'item' : 'items'}
            </ThemedText>
          </View>
          <View style={card}>
            {rows.map((item, index) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/reminders/details', params: { id: item.id } })}
                style={[
                  styles.row,
                  {
                    borderTopWidth: index ? 1 : 0,
                    borderColor: theme.divider,
                    paddingVertical: Spacing.two,
                  },
                ]}>
                <Icon name={completed ? 'check' : item.icon} size={28} color="accent" />
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>{item.title}</ThemedText>
                  <ThemedText
                    style={Typography.caption}
                    themeColor={!completed && item.due < todayDay ? 'error' : !completed && item.due === todayDay ? 'warning' : 'textSecondary'}>
                    {completed
                      ? `Due ${formatDate(item.due)}${reminderClock(item) ? ` · ${reminderClock(item)}` : ''}`
                      : `${dueCountdownLabel(item.due, todayDay)} · ${formatDate(item.due)}${reminderClock(item) ? ` · ${reminderClock(item)}` : ''}`}
                  </ThemedText>
                </View>
                <Icon name="next" size={18} />
              </Pressable>
            ))}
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
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          columnGap: Spacing.two,
        }}>
        {shortcuts.map(({ label, icon, route }) => (
          <Pressable
            key={route}
            accessibilityRole="button"
            onPress={() => router.push(route)}
            style={({ pressed }) => ({
              minHeight: 44,
              justifyContent: 'center',
              opacity: pressed ? 0.65 : 1,
            })}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: Spacing.one,
                paddingHorizontal: Spacing.two,
                paddingVertical: 6,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: theme.accent,
              }}>
              <Icon name={icon} size={15} color="accent" />
              <ThemedText themeColor="accent" style={[Typography.compact, { fontWeight: '600' }]}>
                {label}
              </ThemedText>
            </View>
          </Pressable>
        ))}
      </View>
    </ModuleScreen>
  );
}
