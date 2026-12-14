import { Image } from 'expo-image';
import { type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppHeader } from '@/components/app-header';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography, type ThemeColor } from '@/constants/theme';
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
  children,
  footer,
}: {
  menu?: boolean;
  hero?: keyof typeof heroes;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const theme = useTheme();
  const banner = hero && heroes[hero];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          <View style={styles.page}>
            <AppHeader back={!menu && hero !== 'vault' && hero !== 'reminders'} />
            {banner && (
              <View style={{ alignItems: 'center', gap: Spacing.one }}>
                <Image source={banner[0]} contentFit="contain" style={{ width: '100%', height: 86 }} />
                <ThemedText
                  accessibilityRole="header"
                  style={[Typography.wordmark, { fontSize: 25, textAlign: 'center' }]}>
                  {banner[1]}
                </ThemedText>
                <ThemedText
                  style={[Typography.caption, { textAlign: 'center' }]}
                  themeColor="textSecondary">
                  {banner[2]}
                </ThemedText>
              </View>
            )}
            {children}
            <View style={{ marginTop: 'auto', paddingVertical: Spacing.two }}>{footer}</View>
          </View>
        </ScrollView>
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
