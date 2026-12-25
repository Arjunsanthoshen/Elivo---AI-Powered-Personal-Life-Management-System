import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Glyph } from '@/components/dashboard/controls';
import { useProfile } from '@/components/profile/provider';
import { usePreferences } from '@/components/dashboard/preferences';
import { ThemedText } from '@/components/themed-text';
import { avatars } from '@/constants/dashboard';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const sections = [
  [
    'Workspace',
    [
      ['Dashboard', '/dashboard', 'square.grid.2x2', 'dashboard'],
      ['Reminders', '/reminders', 'bell', 'notifications'],
      ['Consistency Check', '/reminders/consistency', 'checkmark.shield', 'fact_check'],
      ['Choose Your Modules', '/modules', 'slider.horizontal.3', 'tune'],
    ],
  ],
  [
    'Preferences',
    [
      ['Settings', '/settings', 'gearshape', 'settings'],
      ['Help & Support', 'help', 'questionmark.circle', 'help'],
    ],
  ],
] as const;
type Destination = (typeof sections)[number][1][number][1] | '/account';

type DrawerProps = {
  onClose: () => void;
  onHelp: () => void;
  onLogout: () => void;
};

export function NavigationDrawer({ onClose, onHelp, onLogout }: DrawerProps) {
  const { prefs } = usePreferences();
  const { profile } = useProfile();
  const name = profile.data?.name || 'Elivo';
  const theme = useTheme();
  const pathname = usePathname();
  const width = Math.min(useWindowDimensions().width * 0.8, 360);
  const [progress] = useState(() => new Animated.Value(0));
  const closing = useRef(false);

  function animate(open: boolean, after?: () => void) {
    Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration: open ? 240 : 185,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      useNativeDriver: Platform.OS !== 'web',
    }).start(({ finished }) => {
      if (finished) after?.();
    });
  }
  function close(after = onClose) {
    if (closing.current) return;
    closing.current = true;
    animate(false, after);
  }
  function select(destination: Destination) {
    if (destination === 'help') return close(onHelp);
    close(() => {
      onClose();
      if (pathname === destination) return;
      if (destination === '/dashboard') router.dismissTo(destination);
      else router.navigate(destination);
    });
  }

  return (
    <Modal
      transparent
      visible
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={() => {
        if (!closing.current) animate(true);
      }}
      onRequestClose={() => close()}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: theme.scrim, opacity: Animated.multiply(progress, 0.72) },
        ]}>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={() => close()} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={{
          width,
          flex: 1,
          backgroundColor: theme.navigation,
          transform: [
            { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) },
          ],
        }}>
        <SafeAreaView style={styles.container} edges={['top', 'left', 'bottom']}>
          <View style={styles.header}>
            <Image source={require('@/assets/images/elivo.png')} style={styles.mark} />
            <ThemedText style={[Typography.wordmark, styles.brand]}>Elivo</ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              onPress={() => close()}
              style={styles.close}>
              <Glyph ios="xmark" icon="close" color={theme.textSecondary} size={21} />
            </Pressable>
          </View>
          <ScrollView
            style={styles.container}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={name + ', View Profile'}
              onPress={() => select('/account')}
              style={({ pressed }) => [
                styles.profile,
                { borderBottomColor: theme.divider },
                pressed && styles.pressed,
              ]}>
              <Image
                source={avatars[prefs.avatar]}
                style={[styles.avatar, { backgroundColor: theme.tile }]}
              />
              <View style={styles.container}>
                <ThemedText numberOfLines={1} style={Typography.button}>
                  {name}
                </ThemedText>
                <ThemedText style={Typography.caption} themeColor="accent">
                  View Profile
                </ThemedText>
              </View>
              <Glyph
                ios="chevron.right"
                icon="chevron_right"
                size={18}
                color={theme.textSecondary}
              />
            </Pressable>
            {sections.map(([title, items]) => (
              <View key={title} style={styles.section}>
                <ThemedText
                  accessibilityRole="header"
                  themeColor="textSecondary"
                  style={styles.heading}>
                  {title}
                </ThemedText>
                {items.map(([label, path, ios, icon]) => {
                  const active = pathname === path;
                  return (
                    <Pressable
                      key={path}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      aria-selected={active}
                      onPress={() => select(path)}
                      style={({ pressed }) => [
                        styles.row,
                        (active || pressed) && { backgroundColor: theme.tile },
                      ]}>
                      <Glyph
                        ios={ios}
                        icon={icon}
                        size={21}
                        color={active ? theme.accent : theme.textSecondary}
                      />
                      <ThemedText
                        style={[styles.label, active && styles.selected]}
                        themeColor={active ? 'accent' : 'text'}>
                        {label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Logout"
            onPress={() => close(onLogout)}
            style={({ pressed }) => [styles.row, styles.footer, pressed && styles.pressed]}>
            <Glyph
              ios="rectangle.portrait.and.arrow.right"
              icon="logout"
              color={theme.error}
              size={21}
            />
            <ThemedText style={styles.label} themeColor="error">
              Logout
            </ThemedText>
          </Pressable>
        </SafeAreaView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: Spacing.four,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.two,
    gap: 6,
  },
  mark: { width: 26, height: 26 },
  brand: { fontSize: 22, flex: 1 },
  close: {
    width: Controls.height,
    height: Controls.height,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { paddingHorizontal: 12, paddingBottom: Spacing.three },
  profile: {
    marginHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  section: { marginTop: Spacing.four, gap: 2 },
  heading: {
    ...Typography.compact,
    textTransform: 'uppercase',
    fontWeight: '600',
    letterSpacing: 1.2,
    marginLeft: 12,
    marginBottom: 6,
  },
  row: {
    minHeight: Controls.height,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 12,
    paddingVertical: Spacing.two,
  },
  label: { ...Typography.link, flex: 1, fontWeight: '500' },
  selected: { fontWeight: '700' },
  footer: { margin: 12 },
  pressed: { opacity: 0.65 },
});
