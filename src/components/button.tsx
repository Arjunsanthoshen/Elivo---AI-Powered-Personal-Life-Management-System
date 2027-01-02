import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';

import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'neutral';
  icon?: number;
  leading?: ReactNode;
  tintIcon?: boolean;
  disabled?: boolean;
};

export function Button({ label, onPress, variant = 'primary', icon, leading, tintIcon, disabled }: Props) {
  const theme = useTheme();
  const primary = variant === 'primary';
  const neutral = variant === 'neutral';
  const color = disabled
    ? theme.textSecondary
    : primary
      ? theme.onButton
      : neutral
        ? theme.text
        : theme.accent;

  const primaryStyle = disabled
    ? { backgroundColor: theme.backgroundSelected, borderWidth: 1, borderColor: theme.divider }
    : {
        backgroundColor: theme.button,
        ...(Platform.OS === 'web'
          ? { backgroundImage: theme.buttonGradient }
          : { experimental_backgroundImage: theme.buttonGradient }),
      };

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.button,
        primary
          ? primaryStyle
          : { borderWidth: 1, borderColor: disabled ? theme.divider : neutral ? theme.border : theme.accent },
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}>
      {leading}
      {icon && <Image source={icon} tintColor={tintIcon ? color : undefined} style={styles.icon} />}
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
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.7 },
  label: { flexShrink: 1, textAlign: 'center' },
  icon: { width: 22, height: 22 },
});
