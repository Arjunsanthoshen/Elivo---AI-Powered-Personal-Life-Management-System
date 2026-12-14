import { Image } from 'expo-image';
import { type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, type TextInputProps, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

export function FeatureScreen({ title, subtitle, icon, children, footer, back = true }: {
  title: string; subtitle: string; icon: number; children: ReactNode; footer?: ReactNode; back?: boolean;
}) {
  const theme = useTheme();
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.page}>
          <AppHeader back={back} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.hero}>
              <Image source={require('@/assets/images/dashboard/leaves.png')} style={styles.leaves} />
              <View style={[styles.badge, { backgroundColor: theme.tile }]}>
                <Image source={icon} style={styles.icon} />
              </View>
              <ThemedText accessibilityRole="header" style={styles.title}>{title}</ThemedText>
              <ThemedText themeColor="textSecondary" type="small" style={styles.center}>{subtitle}</ThemedText>
            </View>
            {children}
          </ScrollView>
          {footer && <View style={styles.footer}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Field({ style, ...props }: TextInputProps) {
  const theme = useTheme();
  return (
    <TextInput
      placeholderTextColor={theme.placeholder}
      selectionColor={theme.accent}
      {...props}
      style={[styles.field, { color: theme.text, backgroundColor: theme.input, borderColor: theme.inputBorder }, style]}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 18 },
  content: { gap: 12, paddingBottom: 18 },
  hero: { alignItems: 'center', gap: 4, paddingTop: 10, paddingBottom: 14 },
  leaves: { position: 'absolute', width: 140, height: 76, top: 8, opacity: 0.65 },
  badge: { padding: 13, borderRadius: 24, marginBottom: 4 },
  icon: { width: 38, height: 38 },
  title: { fontSize: 27, lineHeight: 34, fontWeight: '800' },
  center: { textAlign: 'center' },
  footer: { paddingTop: 8, paddingBottom: 8 },
  field: { borderWidth: 1, borderRadius: 16, minHeight: 48, paddingHorizontal: 13, fontSize: 16 },
});
