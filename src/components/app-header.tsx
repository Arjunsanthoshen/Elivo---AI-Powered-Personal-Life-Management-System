import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog, Row } from '@/components/dashboard/controls';
import { Logout } from '@/components/dashboard/logout';
import { usePreferences } from '@/components/dashboard/preferences';
import { formatDate } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const links = [
  ['Dashboard', '/dashboard'],
  ['Choose Your Modules', '/modules'],
  ['Settings', '/settings'],
  ['My Account', '/account'],
  ['Personal Profile', '/profile'],
  ['Form Autofill', '/autofill'],
  ['Document Vault', '/documents'],
  ['Reminders', '/reminders'],
  ['Detected Deadlines', '/reminders/deadlines'],
  ['Consistency Check', '/reminders/consistency'],
] as const;
type Panel = 'Menu' | 'Notifications' | 'Logout';

export function AppHeader({ back }: { back?: boolean }) {
  const theme = useTheme();
  const pathname = usePathname();
  const [panel, setPanel] = useState<Panel | null>(null);
  const { prefs, read, markRead } = usePreferences();
  const { items } = useReminders();
  const upcoming = items
    .filter((item) => !item.completed)
    .sort((a, b) => a.due - b.due)
    .slice(0, 3);
  const unread = prefs.notifications && !read && upcoming.length > 0;
  const close = () => setPanel(null);
  function show(value: Panel) {
    Keyboard.dismiss();
    setPanel(value);
  }
  return (
    <>
      <View style={styles.header}>
        {back ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={styles.action}
            onPress={() =>
              router.canGoBack()
                ? router.back()
                : router.replace(
                    pathname.startsWith('/reminders/')
                      ? '/reminders'
                      : pathname.startsWith('/documents/')
                        ? '/documents'
                        : '/dashboard',
                  )
            }>
            <Image
              source={require('@/assets/images/documents/back.png')}
              tintColor={theme.icon}
              style={styles.icon}
            />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Menu"
            style={styles.action}
            onPress={() => show('Menu')}>
            <Image
              source={require('@/assets/images/dashboard/menu.png')}
              tintColor={theme.icon}
              style={styles.icon}
            />
          </Pressable>
        )}
        <View style={styles.brand}>
          <Image source={require('@/assets/images/elivo.png')} style={styles.mark} />
          <ThemedText style={Typography.wordmark}>Elivo</ThemedText>
        </View>
        {back ? (
          <View style={styles.action} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              unread ? `Notifications, ${upcoming.length} unread` : 'Notifications'
            }
            style={styles.action}
            onPress={() => {
              markRead();
              show('Notifications');
            }}>
            <Image
              source={require('@/assets/images/dashboard/bell.png')}
              tintColor={theme.icon}
              style={styles.icon}
            />
            {unread && (
              <View
                style={[
                  styles.dot,
                  { backgroundColor: theme.unread, borderColor: theme.background },
                ]}
              />
            )}
          </Pressable>
        )}
      </View>

      {panel === 'Logout' ? (
        <Logout close={close} />
      ) : (
        panel && (
          <Dialog title={panel} close={close}>
            {panel === 'Menu' ? (
              <>
                {links.map(([label, path]) =>
                  pathname === path || (path === '/autofill' && !prefs.enabled.Autofill) ? null : (
                    <Button
                      key={path}
                      label={label}
                      variant="outline"
                      onPress={() => {
                        close();
                        if (path === '/dashboard') router.dismissTo(path);
                        else router.navigate(path);
                      }}
                    />
                  ),
                )}
                <Button label="Log Out" onPress={() => setPanel('Logout')} />
              </>
            ) : (
              <>
                <ThemedText type="small">
                  Demo reminders • {prefs.notifications ? 'Alerts enabled' : 'Alerts muted'}
                </ThemedText>
                {!upcoming.length && <ThemedText>No pending reminders.</ThemedText>}
                {upcoming.map(({ id, title, due }) => (
                  <Row
                    key={id}
                    title={title}
                    detail={formatDate(due)}
                    onPress={() => {
                      close();
                      router.push({ pathname: '/reminders/details', params: { id } });
                    }}
                  />
                ))}
              </>
            )}
          </Dialog>
        )
      )}
    </>
  );
}
const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginHorizontal: -6,
  },
  action: { height: 48, width: 48, justifyContent: 'center', alignItems: 'center' },
  icon: { width: 22, height: 22 },
  dot: {
    position: 'absolute',
    top: 9,
    right: 8,
    width: 10,
    height: 10,
    borderWidth: 1,
    borderRadius: 5,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mark: { width: 34, height: 34 },
});
