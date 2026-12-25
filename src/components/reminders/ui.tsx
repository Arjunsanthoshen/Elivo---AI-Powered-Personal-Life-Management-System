import { router } from 'expo-router';
import { type ReactNode } from 'react';
import { Keyboard, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glyph } from '@/components/dashboard/controls';
import { Icon, icons, styles } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function openFile(id: string) {
  Keyboard.dismiss();
  router.push({ pathname: '/documents/viewer', params: { id } });
}

export type ReminderMenuAction = 'toggleComplete' | 'delete';

export function ReminderMenu({
  visible,
  completed,
  disabled = false,
  close,
  select,
}: {
  visible: boolean;
  completed: boolean;
  disabled?: boolean;
  close: () => void;
  select: (action: ReminderMenuAction) => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  if (!visible) return null;
  const actions = [
    {
      key: 'toggleComplete' as const,
      label: completed ? 'Reopen' : 'Mark as Complete',
      ios: completed ? 'arrow.uturn.backward.circle' : 'checkmark.circle',
      icon: completed ? 'replay' : 'check_circle',
      danger: false,
    },
    {
      key: 'delete' as const,
      label: 'Delete Reminder',
      ios: 'trash',
      icon: 'delete',
      danger: true,
    },
  ] as const;

  return (
    <Modal transparent visible animationType="fade" onRequestClose={close}>
      <View style={menuStyles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss reminder actions"
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
        <View
          pointerEvents="box-none"
          style={[menuStyles.anchor, { top: insets.top + 52 }]}>
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={close}
            style={[
              menuStyles.menu,
              {
                backgroundColor: theme.card,
                borderColor: theme.divider,
                shadowColor: theme.shadow,
              },
            ]}>
            {actions.map((action, index) => (
              <Pressable
                key={action.key}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => {
                  close();
                  select(action.key);
                }}
                style={({ pressed }) => [
                  menuStyles.item,
                  index > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderColor: theme.divider,
                  },
                  pressed && { backgroundColor: theme.backgroundElement },
                  disabled && { opacity: 0.45 },
                ]}>
                <Glyph
                  ios={action.ios}
                  icon={action.icon}
                  color={action.danger ? theme.error : theme.icon}
                  size={21}
                />
                <ThemedText
                  type="small"
                  themeColor={action.danger ? 'error' : 'text'}
                  style={{ flex: 1 }}>
                  {action.label}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const menuStyles = StyleSheet.create({
  overlay: { flex: 1 },
  anchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: Spacing.three,
  },
  menu: {
    width: 224,
    borderRadius: Controls.radius,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    elevation: 9,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 1,
    shadowRadius: 14,
  },
  item: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
});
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
