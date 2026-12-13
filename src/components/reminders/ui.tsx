import { router } from 'expo-router';
import { type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { initialFiles } from '@/components/documents/data';
import { Icon, icons, styles } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function openFile(id: string) {
  Keyboard.dismiss();
  router.push({ pathname: '/documents/viewer', params: { id } });
}
export function fileById(id?: string) {
  return initialFiles.find((file) => file.id === id);
}
export function PdfBadge() {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.center,
        { backgroundColor: theme.error + '10', borderRadius: 10, width: 42, height: 46 },
      ]}>
      <Icon name="file" color="error" size={30} />
      <ThemedText
        style={{
          position: 'absolute',
          bottom: 7,
          borderRadius: 3,
          paddingHorizontal: 3,
          fontSize: 10,
          lineHeight: 14,
          fontWeight: '800',
          backgroundColor: theme.error,
          color: theme.background,
        }}>
        PDF
      </ThemedText>
    </View>
  );
}
export function Row({
  icon,
  label,
  children,
  onPress,
  expanded,
}: {
  icon: keyof typeof icons;
  label: string;
  children: ReactNode;
  onPress?: () => void;
  expanded?: boolean;
}) {
  const theme = useTheme();
  const content = (
    <>
      <Icon name={icon} color="accent" size={25} />
      <View style={{ flex: 1, gap: 2 }}>
        <ThemedText style={Typography.caption} themeColor="textSecondary">
          {label}
        </ThemedText>
        {children}
      </View>
      {onPress && <Icon name="next" size={18} rotation={expanded ? -90 : 90} />}
    </>
  );
  const style = [
    styles.row,
    { minHeight: 62, borderColor: theme.divider, borderBottomWidth: StyleSheet.hairlineWidth },
  ];
  return onPress ? (
    <Pressable
      style={style}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={onPress}>
      {content}
    </Pressable>
  ) : (
    <View style={style}>{content}</View>
  );
}
export function Options({
  options,
  selected,
  choose,
}: {
  options: readonly string[];
  selected: string;
  choose: (index: number) => void;
}) {
  const theme = useTheme();
  return (
    <View style={{ backgroundColor: theme.summary, paddingHorizontal: Spacing.two }}>
      {options.map((label, index) => (
        <Pressable
          key={label}
          accessibilityRole="radio"
          accessibilityState={{ checked: label === selected }}
          onPress={() => choose(index)}
          style={[styles.row, { minHeight: 44 }]}>
          <ThemedText type="small" style={{ flex: 1 }}>
            {label}
          </ThemedText>
          {label === selected && <Icon name="check" color="accent" />}
        </Pressable>
      ))}
    </View>
  );
}
