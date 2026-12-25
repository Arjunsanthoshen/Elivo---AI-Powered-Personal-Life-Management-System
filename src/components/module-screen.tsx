import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppHeader } from '@/components/app-header';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export const icons = {
  add: require('@/assets/images/reminders/add.png'),
  car: require('@/assets/images/reminders/car.png'),
  tuition: require('@/assets/images/reminders/tuition.png'),
  card: require('@/assets/images/reminders/card.png'),
  date: require('@/assets/images/reminders/date.png'),
  note: require('@/assets/images/reminders/note.png'),
  warning: require('@/assets/images/reminders/warning.png'),
  pin: require('@/assets/images/reminders/pin.png'),
  open: require('@/assets/images/reminders/open.png'),
  file: require('@/assets/images/reminders/file.png'),
  review: require('@/assets/images/reminders/review.png'),
  bell: require('@/assets/images/dashboard/bell.png'),
  plus: require('@/assets/images/documents/plus.png'),
  cloud: require('@/assets/images/documents/cloud.png'),
  check: require('@/assets/images/documents/check.png'),
  next: require('@/assets/images/documents/next.png'),
  scan: require('@/assets/images/documents/scan.png'),
  choose: require('@/assets/images/documents/folder.png'),
  shield: require('@/assets/images/documents/shield.png'),
  share: require('@/assets/images/documents/share.png'),
  zoom: require('@/assets/images/documents/zoom.png'),
  edit: require('@/assets/images/documents/edit.png'),
  calendar: require('@/assets/images/dashboard/calendar.png'),
};
const heroes = {
  reminders: [
    require('@/assets/images/reminders/calendar.png'),
    'Reminders',
    'Stay on top of important dates.',
  ],
  deadlines: [
    require('@/assets/images/documents/review.png'),
    'Detected Deadlines',
    'Important dates found in your documents.',
  ],
  details: [
    require('@/assets/images/reminders/details.png'),
    'Reminder Details',
    'View and update reminder information.',
  ],
  consistency: [
    require('@/assets/images/reminders/compare.png'),
    'Consistency Check',
    'Compare key details across your documents.',
  ],
  vault: [
    require('@/assets/images/documents/vault.png'),
    'Document Vault',
    'Store, view, and manage your important documents.',
  ],
  upload: [
    require('@/assets/images/documents/upload.png'),
    'Upload Document',
    'Add a new document to your vault.',
  ],
  review: [
    require('@/assets/images/documents/review.png'),
    'Extracted Information',
    'Review and confirm the details from your document.',
  ],
} as const;

export function Icon({
  name,
  size = 22,
  color = 'icon',
  rotation = 0,
}: {
  name: keyof typeof icons;
  size?: number;
  color?: ThemeColor;
  rotation?: number;
}) {
  const theme = useTheme();
  return (
    <Image
      source={icons[name]}
      tintColor={theme[color]}
      style={{ width: size, height: size, transform: [{ rotate: rotation + 'deg' }] }}
    />
  );
}

export function ModuleScreen({
  menu = false,
  hero,
  compactHero = false,
  heroSize = 'default',
  headerRight,
  children,
  footer,
  floatingAction,
  floatingActionDisabled = false,
  refreshing = false,
  onRefresh,
}: {
  menu?: boolean;
  hero?: keyof typeof heroes;
  compactHero?: boolean;
  heroSize?: 'default' | 'compact';
  headerRight?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  floatingAction?: ReactNode;
  floatingActionDisabled?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const theme = useTheme();
  const banner = hero && heroes[hero];
  const subtle = heroSize === 'compact';
  const [actionHeight, setActionHeight] = useState<number>(Controls.height);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} colors={[theme.accent]} /> : undefined}
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          <View style={[styles.page, !!floatingAction && { paddingBottom: actionHeight + Spacing.five + Spacing.three }]}>
            <AppHeader back={!menu && hero !== 'vault' && hero !== 'reminders'} rightAction={headerRight} />
            {banner && (
              <View style={{ alignItems: compactHero ? 'flex-start' : 'center', gap: subtle ? 2 : Spacing.one, marginBottom: subtle ? -4 : 0 }}>
                {!compactHero && <Image source={banner[0]} contentFit="contain" style={{ width: '100%', height: subtle ? 52 : 86 }} />}
                <ThemedText
                  accessibilityRole="header"
                  style={[Typography.wordmark, { fontSize: subtle ? 22 : 25, lineHeight: subtle ? 27 : 33, textAlign: compactHero ? 'left' : 'center' }]}>
                  {banner[1]}
                </ThemedText>
                {!compactHero && <ThemedText
                  style={[Typography.caption, { textAlign: 'center' }]}
                  themeColor="textSecondary">
                  {banner[2]}
                </ThemedText>}
              </View>
            )}
            {children}
            {!floatingAction && <View style={{ marginTop: 'auto', paddingVertical: Spacing.two }}>{footer}</View>}
          </View>
        </ScrollView>
        {!!floatingAction && (
          <View pointerEvents="box-none" style={styles.floatingActionArea}>
            <View
              onLayout={event => setActionHeight(event.nativeEvent.layout.height)}
              style={[
                styles.floatingAction,
                { shadowColor: theme.shadow, backgroundColor: theme.button },
                floatingActionDisabled && { elevation: 0, shadowOpacity: 0, backgroundColor: 'transparent' },
              ]}>
              {floatingAction}
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 560,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    gap: 14,
  },
  floatingActionArea: {
    position: 'absolute',
    bottom: Spacing.three,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: Spacing.three,
  },
  floatingAction: {
    borderRadius: 999,
    elevation: 5,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  center: { alignItems: 'center', justifyContent: 'center' },
  label: { ...Typography.link, fontWeight: '700' },
});
