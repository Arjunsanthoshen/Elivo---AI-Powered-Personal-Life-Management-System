import { Image } from 'expo-image';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';

import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'neutral';
  icon?: number;
};

export function Button({ label, onPress, variant = 'primary', icon }: Props) {
  const theme = useTheme();
  const primary = variant === 'primary';
  const neutral = variant === 'neutral';
  const color = primary ? Controls.onPrimary : neutral ? theme.text : theme.accent;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primary : { borderWidth: 1, borderColor: neutral ? theme.border : theme.accent },
        pressed && styles.pressed,
      ]}>
      {icon && <Image source={icon} style={styles.icon} />}
      <Text style={[neutral ? Typography.link : Typography.button, styles.label, { color }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: Controls.height,
    borderRadius: Controls.radius,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  primary: {
    backgroundColor: Controls.primary,
    ...(Platform.OS === 'web'
      ? { backgroundImage: Controls.gradient }
      : { experimental_backgroundImage: Controls.gradient }),
  },
  pressed: { opacity: 0.75 },
  label: { flexShrink: 1, textAlign: 'center' },
  icon: { width: 22, height: 22 },
});
