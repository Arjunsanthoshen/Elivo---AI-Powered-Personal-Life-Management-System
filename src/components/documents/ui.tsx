import { Image } from 'expo-image';
import { type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppHeader } from '@/components/app-header';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography, type ThemeColor } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import type { VaultFile } from './data';

export const icons = {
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

export function DocumentScreen({
  hero,
  children,
  footer,
}: {
  hero?: keyof typeof heroes;
  children: ReactNode;
  footer: ReactNode;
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
            <AppHeader back={hero !== 'vault'} />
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

export function FileRow({
  file,
  onPress,
  onRemove,
}: {
  file: VaultFile;
  onPress?: () => void;
  onRemove?: () => void;
}) {
  const card = useCardStyle();
  const logo =
    file.category === 'Education'
      ? require('@/assets/images/documents/red.png')
      : file.category === 'Insurance'
        ? require('@/assets/images/documents/teal.png')
        : require('@/assets/images/documents/blue.png');
  const content = (
    <>
      <Image source={logo} style={{ width: 30, height: 35 }} />
      <View style={{ flex: 1 }}>
        <ThemedText style={Typography.link}>{file.name}</ThemedText>
        <ThemedText themeColor="textSecondary" style={Typography.caption}>
          {onRemove ? file.size + '  •  PDF' : file.category + '  •  ' + file.size}
        </ThemedText>
      </View>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove file"
          hitSlop={10}
          onPress={onRemove}>
          <Icon name="plus" rotation={45} />
        </Pressable>
      ) : (
        <Icon name="next" size={18} />
      )}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={[card, styles.row]}>
      {content}
    </Pressable>
  ) : (
    <View style={[card, styles.row]}>{content}</View>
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
