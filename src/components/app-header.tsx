import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { HelpContent } from '@/components/dashboard/help';
import { NavigationDrawer } from '@/components/navigation-drawer';
import { Dialog } from '@/components/dashboard/controls';
import { Logout } from '@/components/dashboard/logout';
import { useVault } from '@/components/documents/vault';
import { NotificationCenterModal } from '@/components/notifications/center';
import { useNotifications } from '@/components/notifications/store';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Panel = 'Menu' | 'Notifications' | 'Logout' | 'Help & Support';

export function AppHeader({ back, rightAction }: { back?: boolean; rightAction?: ReactNode }) {
  const theme = useTheme();
  const pathname = usePathname();
  const [panel, setPanel] = useState<Panel | null>(null);
  const { unreadCount, refresh: refreshNotifications } = useNotifications();
  const { startProcessing } = useVault();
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
          rightAction ?? <View style={styles.action} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'
            }
            style={styles.action}
            onPress={() => {
              void refreshNotifications();
              show('Notifications');
            }}>
            <Image
              source={require('@/assets/images/dashboard/bell.png')}
              tintColor={theme.icon}
              style={styles.icon}
            />
            {unreadCount > 0 && (
              <View
                accessibilityLabel="Unread notifications"
                style={[
                  styles.unreadDot,
                  { backgroundColor: theme.error, borderColor: theme.background },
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
      ) : panel === 'Notifications' ? (
        <NotificationCenterModal
          visible
          onClose={close}
          onRetryDocument={(documentId) => startProcessing(documentId)}
        />
      ) : (
        panel && (
          <Dialog title={panel} close={close}>
            <HelpContent />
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
  unreadDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 10,
    height: 10,
    borderWidth: 1.5,
    borderRadius: 5,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mark: { width: 34, height: 34 },
});
