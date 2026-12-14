import { Image } from 'expo-image';
import { SymbolView, type SFSymbol, type AndroidSymbol } from 'expo-symbols';
import { type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Typography, Controls } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { usePreferences } from './preferences';

export function Glyph({
  ios,
  icon,
  size = 24,
  color,
}: {
  ios: SFSymbol;
  icon: AndroidSymbol;
  size?: number;
  color?: string;
}) {
  const theme = useTheme();
  return (
    <SymbolView
      name={{ ios, android: icon, web: icon }}
      tintColor={color ?? theme.accent}
      size={size}
    />
  );
}
export function Heading({
  title,
  description,
  art,
}: {
  title: string;
  description: string;
  art?: 'modules' | 'settings';
}) {
  const theme = useTheme();
  const { error } = usePreferences();
  return (
    <View style={{ alignItems: 'center', gap: 3 }}>
      {art && (
        <View style={{ width: 224, height: 72, alignItems: 'center', justifyContent: 'center' }}>
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              width: '100%',
              height: 46,
              borderRadius: 30,
              backgroundColor: theme.tile,
            }}
          />
          {[false, true].map((right) => (
            <Image
              key={String(right)}
              source={require('@/assets/images/dashboard/leaves.png')}
              style={{
                position: 'absolute',
                bottom: 0,
                left: right ? 148 : 0,
                width: 76,
                height: 68,
                transform: [{ scaleX: right ? 1 : -1 }],
              }}
            />
          ))}
          <View
            style={{
              backgroundColor: art === 'modules' ? theme.card : theme.tile,
              borderRadius: 18,
              paddingHorizontal: 14,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}>
            <Glyph ios="gearshape.fill" icon="settings" size={64} color={theme.info} />
            {art === 'modules' && <Glyph ios="checklist" icon="checklist" size={32} />}
          </View>
        </View>
      )}
      <ThemedText
        accessibilityRole="header"
        style={[Typography.wordmark, { fontSize: 24, textAlign: 'center' }]}>
        {title}
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={[Typography.caption, { textAlign: 'center' }]}>
        {description}
      </ThemedText>
      {error && (
        <ThemedText themeColor="error" type="small">
          Local storage unavailable. Changes may only last this session.
        </ThemedText>
      )}
    </View>
  );
}
type RowProps = {
  title: string;
  detail?: string;
  leading?: ReactNode;
  divider?: boolean;
  danger?: boolean;
} & ({ value: boolean; toggle: (next: boolean) => void } | { onPress: () => void });
export function Row(props: RowProps) {
  const theme = useTheme();
  const { title, detail, leading, divider, danger } = props;
  const toggle = 'toggle' in props;
  return (
    <Pressable
      accessibilityRole={toggle ? 'switch' : 'button'}
      accessibilityLabel={title}
      accessibilityHint={detail}
      accessibilityState={toggle ? { checked: props.value } : undefined}
      onPress={() => (toggle ? props.toggle(!props.value) : props.onPress())}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          minHeight: 52,
          paddingHorizontal: 12,
          paddingVertical: 7,
          opacity: pressed ? 0.65 : 1,
        },
        divider && { borderTopWidth: 1, borderColor: theme.divider },
      ]}>
      {leading}
      <View style={{ flex: 1 }}>
        <ThemedText type="smallBold" themeColor={danger ? 'error' : 'text'}>
          {title}
        </ThemedText>
        {detail && (
          <ThemedText style={Typography.compact} themeColor="textSecondary">
            {detail}
          </ThemedText>
        )}
      </View>
      {toggle ? (
        <View pointerEvents="none">
          <Switch
            accessible={false}
            value={props.value}
            onValueChange={props.toggle}
            trackColor={{ false: theme.border, true: theme.button }}
            thumbColor={theme.onButton}
          />
        </View>
      ) : (
        <Glyph ios="chevron.right" icon="chevron_right" color={theme.icon} size={20} />
      )}
    </Pressable>
  );
}

export function Dialog({
  title,
  children,
  close,
  cancel = 'Close',
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  cancel?: string;
}) {
  const theme = useTheme();
  return (
    <Modal transparent animationType="fade" onRequestClose={close} visible>
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.scrim }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18 }}>
          <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={close} />
          <View
            style={{
              width: '100%',
              maxWidth: Controls.maxWidth,
              maxHeight: '95%',
              backgroundColor: theme.card,
              borderRadius: Controls.radius,
            }}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 20, gap: 14 }}>
              <ThemedText accessibilityRole="header" style={Typography.heading}>
                {title}
              </ThemedText>
              {children}
              <Button label={cancel} variant="outline" onPress={close} />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
