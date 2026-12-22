import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { HelpContent } from '@/components/dashboard/help';
import { NavigationDrawer } from '@/components/navigation-drawer';
import { Dialog, Row } from '@/components/dashboard/controls';
import { Logout } from '@/components/dashboard/logout';
import { usePreferences } from '@/components/dashboard/preferences';
import { formatDate } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Panel = 'Menu' | 'Notifications' | 'Logout' | 'Help & Support';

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
                      : pathname.startsWith('/family/')
                        ? '/family'
                        : pathname.startsWith('/goals/')
                          ? '/goals'
                          : pathname.startsWith('/lifestyle/')
                            ? '/lifestyle'
                            : pathname.startsWith('/documents/')
                        ? '/documents'
                        : pathname.startsWith('/food/')
                          ? '/food'
                          : pathname.startsWith('/health/')
                          ? '/health'
                          : pathname.startsWith('/journal/')
                          ? '/journal'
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

      {panel === 'Menu' ? (
        <NavigationDrawer
          onClose={close}
          onHelp={() => setPanel('Help & Support')}
          onLogout={() => setPanel('Logout')}
        />
      ) : panel === 'Logout' ? (
        <Logout close={close} />
      ) : (
        panel && (
          <Dialog title={panel} close={close}>
            {panel === 'Help & Support' ? (
              <HelpContent />
            ) : (
              <>
                <ThemedText type="small">
                  Reminder alerts • {prefs.notifications ? 'Alerts enabled' : 'Alerts muted'}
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
