import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { activities, reminder } from '@/constants/dashboard';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type Panel = { title: string; message?: string; menu?: boolean };

export function AppHeader({ back }: { back?: boolean }) {
  const theme = useTheme();
  const pathname = usePathname();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [unread, setUnread] = useState(true);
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
                : router.replace(pathname.startsWith('/reminders/') ? '/reminders' : '/documents')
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
            onPress={() => show({ title: 'Menu', menu: true })}>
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
            accessibilityLabel={unread ? 'Notifications, 1 unread' : 'Notifications'}
            style={styles.action}
            onPress={() => {
              setUnread(false);
              show({ title: 'Notifications', message: reminder.label + '\n' + reminder.time });
            }}>
            <Image
              source={require('@/assets/images/dashboard/bell.png')}
              tintColor={theme.icon}
              style={styles.icon}
            />
            {unread && (
              <View
                style={[styles.dot, { backgroundColor: theme.unread, borderColor: theme.background }]}
              />
            )}
          </Pressable>
        )}
      </View>
      {!back && <DashboardDialog panel={panel} close={() => setPanel(null)} />}
    </>
  );
}

export function DashboardDialog({ panel, close }: { panel: Panel | null; close: () => void }) {
  const theme = useTheme();
  const pathname = usePathname();
  const { signOut } = useSession();
  return (
    <Modal transparent visible={!!panel} animationType="fade" onRequestClose={close}>
      <View style={[styles.overlay, { backgroundColor: theme.scrim }]}>
        <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[styles.dialog, { backgroundColor: theme.card }]}>
          <ScrollView contentContainerStyle={styles.dialogContent}>
            <ThemedText accessibilityRole="header" style={Typography.heading}>
              {panel?.title}
            </ThemedText>
            {panel?.menu ? (
              <>
                {pathname !== '/dashboard' && (
                  <Button
                    label="Dashboard"
                    onPress={() => {
                      close();
                      router.dismissTo('/dashboard');
                    }}
                  />
                )}
                {pathname !== '/reminders' && (
                  <Button
                    label="Reminders"
                    onPress={() => {
                      close();
                      router.push('/reminders');
                    }}
                  />
                )}
                <Button
                  label="Detected Deadlines"
                  variant="outline"
                  onPress={() => {
                    close();
                    router.push('/reminders/deadlines');
                  }}
                />
                <Button
                  label="Consistency Check"
                  variant="outline"
                  onPress={() => {
                    close();
                    router.push('/reminders/consistency');
                  }}
                />
                <Button
                  label="Settings"
                  onPress={() => {
                    close();
                    router.push('/settings');
                  }}
                />
                <Button label="Log Out" variant="outline" onPress={signOut} />
              </>
            ) : panel?.message ? (
              <ThemedText>{panel.message}</ThemedText>
            ) : (
              activities.map(({ label, time }) => (
                <View key={label}>
                  <ThemedText type="smallBold">{label}</ThemedText>
                  <ThemedText themeColor="textSecondary" style={Typography.caption}>
                    {time}
                  </ThemedText>
                </View>
              ))
            )}
            <Button label="Close" onPress={close} />
          </ScrollView>
        </View>
      </View>
    </Modal>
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
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  dialog: {
    width: '100%',
    maxWidth: Controls.maxWidth,
    maxHeight: '90%',
    borderRadius: Controls.radius,
  },
  dialogContent: { padding: Spacing.four, gap: Spacing.three },
});
