import { StyleSheet, View } from 'react-native';
import type { AndroidSymbol, SFSymbol } from 'expo-symbols';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export function EmptyState({
  ios,
  icon,
  title,
  description,
  actionLabel,
  onAction,
  actionVariant = 'outline',
}: {
  ios: SFSymbol;
  icon: AndroidSymbol;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: 'primary' | 'outline';
}) {
  const card = useCardStyle();
  const theme = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[card, styles.container]}>
      <View style={[styles.badge, { backgroundColor: theme.tile }]}>
        <Glyph ios={ios} icon={icon} size={28} color={theme.accent} />
      </View>
      <ThemedText style={[Typography.heading, styles.text]}>{title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.text, styles.description]}>
        {description}
      </ThemedText>
      {actionLabel && onAction && (
        <View style={styles.action}>
          <Button label={actionLabel} variant={actionVariant} onPress={onAction} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  badge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  text: {
    textAlign: 'center',
  },
  description: {
    maxWidth: 300,
  },
  action: {
    marginTop: Spacing.one,
    minWidth: 180,
  },
});
