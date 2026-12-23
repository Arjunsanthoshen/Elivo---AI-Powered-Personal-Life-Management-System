import { Image } from 'expo-image';
import { useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Controls, Spacing, Typography } from '@/constants/theme';
import { useAppearance, useTheme } from '@/hooks/use-theme';

type Props = ComponentProps<typeof TextInput> & {
  label: string;
  icon?: number;
  error?: string;
};

export function FormInput({ label, icon, error, secureTextEntry, ...props }: Props) {
  const theme = useTheme();
  const { scheme } = useAppearance();
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const borderColor = error ? theme.error : focused ? theme.accent : theme.inputBorder;

  return (
    <View>
      <View style={[styles.field, { borderColor, backgroundColor: theme.input, paddingLeft: icon ? Spacing.three : 2 }]}>
        {icon !== undefined && <Image source={icon} tintColor={theme.placeholder} style={styles.icon} />}
        <TextInput
          accessibilityLabel={label}
          placeholder={label}
          placeholderTextColor={theme.placeholder}
          selectionColor={theme.accent}
          keyboardAppearance={scheme}
          autoCapitalize="none"
          autoCorrect={false}
          {...props}
          secureTextEntry={secureTextEntry && !visible}
          onFocus={(event) => {
            setFocused(true);
            props.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            props.onBlur?.(event);
          }}
          style={[Typography.input, styles.input, { color: theme.text }, props.style]}
        />
        {secureTextEntry && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
            onPress={() => setVisible(!visible)}
            style={styles.toggle}>
            <Image
              source={visible ? require('@/assets/images/icons/hidden.png') : require('@/assets/images/icons/eye.png')}
              tintColor={theme.placeholder}
              style={styles.icon}
            />
          </Pressable>
        )}
      </View>
      {error && (
        <Text accessibilityLiveRegion="polite" style={[Typography.caption, { color: theme.error }]}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Controls.radius,
    paddingLeft: Spacing.three,
    minHeight: Controls.height,
  },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 10, minHeight: Controls.height - 2 },
  toggle: { width: Controls.height, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  icon: { width: Controls.icon, height: Controls.icon },
});
