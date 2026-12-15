import { Image } from 'expo-image';
import { router } from 'expo-router';
import { type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function backToLogin() {
  Keyboard.dismiss();
  router.dismissTo('/');
}

type Props = {
  title?: string;
  hideBack?: boolean;
  description: string;
  illustration: number;
  children: ReactNode;
};

export function AuthScreen({ title, hideBack, description, illustration, children }: Props) {
  const theme = useTheme();
  const secondary = !!title;
  const tagline = (
    <Text style={[Typography.body, styles.tagline, { color: theme.textSecondary }]}>{description}</Text>
  );
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}>
          <View style={styles.panel}>
            <View style={styles.brand}>
              {secondary && !hideBack && (
                <Pressable
                  accessibilityLabel="Back to login"
                  accessibilityRole="button"
                  onPress={backToLogin}
                  style={styles.back}>
                  <Image
                    source={require('@/assets/images/documents/back.png')}
                    tintColor={theme.icon}
                    style={{ width: 24, height: 24 }}
                  />
                </Pressable>
              )}
              <Image
                source={require('@/assets/images/elivo.png')}
                style={secondary ? styles.smallMark : styles.mark}
              />
              <Text
                accessibilityRole={secondary ? undefined : 'header'}
                style={[
                  secondary ? Typography.wordmark : Typography.brand,
                  { color: theme.text, flexShrink: 1 },
                ]}>
                Elivo
              </Text>
            </View>
            {!secondary && tagline}
            <Image
              source={illustration}
              contentFit="contain"
              style={[styles.art, secondary && styles.smallArt]}
            />
            {secondary && (
              <View style={{ marginBottom: Spacing.three }}>
                <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.center]}>
                  {title}
                </ThemedText>
                {tagline}
              </View>
            )}
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function LoginLink({ register = false }: { register?: boolean }) {
  return (
    <Pressable accessibilityRole="link" style={styles.link} onPress={backToLogin}>
      {register && (
        <ThemedText type="small" themeColor="textSecondary">
          Already have an account?
        </ThemedText>
      )}
      <ThemedText themeColor="accent" style={Typography.link}>
        {register ? 'Log In' : 'Back to Login'}
      </ThemedText>
    </Pressable>
  );
}

export function AuthDialog({
  title,
  message,
  action = 'Close',
  onClose,
}: {
  title: string;
  message: string;
  action?: string;
  onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={[styles.overlay, { backgroundColor: theme.scrim }]}>
        <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: theme.card }]}>
          <ScrollView contentContainerStyle={{ padding: Spacing.four, gap: Spacing.three }}>
            <ThemedText accessibilityRole="header" style={Typography.heading}>
              {title}
            </ThemedText>
            <ThemedText themeColor="textSecondary">{message}</ThemedText>
            <Button label={action} onPress={onClose} />
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: '5.6%',
    paddingVertical: Spacing.three,
  },
  panel: { width: '100%', maxWidth: Controls.maxWidth },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: Controls.height,
  },
  mark: { width: 52, height: 52 },
  smallMark: { width: 36, height: 36 },
  back: {
    position: 'absolute',
    left: 0,
    width: Controls.height,
    height: Controls.height,
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
  tagline: { alignSelf: 'center', textAlign: 'center', marginTop: Spacing.two, maxWidth: 320 },
  art: { width: '100%', aspectRatio: 320 / 164, marginVertical: Spacing.three },
  smallArt: { maxHeight: 142, marginVertical: Spacing.two },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    minHeight: Controls.height,
    gap: Spacing.one,
    marginTop: Spacing.two,
  },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  dialog: {
    width: '100%',
    maxWidth: Controls.maxWidth,
    maxHeight: '90%',
    borderRadius: Controls.radius,
  },
});
