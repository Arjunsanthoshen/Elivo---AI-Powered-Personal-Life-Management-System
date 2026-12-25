import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useNotifications } from './store';
import { resolveNotificationTarget, TOAST_DURATION_MS, type AppNotificationType } from './types';

function toastTone(type: AppNotificationType) {
  if (type === 'document_ready_for_review') {
    return { ios: 'doc.text.magnifyingglass' as const, android: 'fact_check' as const, colorKey: 'warning' as const };
  }
  if (type === 'document_analyzed') {
    return { ios: 'checkmark.circle.fill' as const, android: 'check_circle' as const, colorKey: 'success' as const };
  }
  if (type === 'document_processing_failed') {
    return { ios: 'exclamationmark.triangle.fill' as const, android: 'error' as const, colorKey: 'error' as const };
  }
  return { ios: 'doc.text' as const, android: 'description' as const, colorKey: 'info' as const };
}

export function NotificationToastHost() {
  const { activeToast, dismissToast, markAsRead } = useNotifications();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const [translateY] = useState(() => new Animated.Value(-24));
  const [opacity] = useState(() => new Animated.Value(0));
  const activeKey = activeToast?.eventKey;

  useEffect(() => {
    if (!activeKey) return;
    translateY.setValue(-24);
    opacity.setValue(0);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.spring(translateY, { toValue: 0, friction: 9, tension: 80, useNativeDriver: true }),
    ]).start();

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: 180, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: -16, duration: 180, useNativeDriver: true }),
      ]).start(() => dismissToast(activeKey));
    }, TOAST_DURATION_MS);

    return () => clearTimeout(timer);
  }, [activeKey, dismissToast, opacity, translateY]);

  if (!activeToast) return null;

  const tone = toastTone(activeToast.type);
  const accentColor = theme[tone.colorKey];
  const isProcessing = activeToast.type === 'document_processing_started';
  const target = resolveNotificationTarget(activeToast);

  function handleOpen() {
    if (!activeToast) return;
    void markAsRead(activeToast.id);
    dismissToast(activeToast.eventKey);
    if (target) router.push(target);
  }

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.overlay,
        { top: Math.max(insets.top, Spacing.two) + 6 },
      ]}>
      <Animated.View
        style={[
          styles.banner,
          {
            backgroundColor: theme.card,
            borderColor: theme.divider,
            borderLeftColor: accentColor,
            shadowColor: theme.shadow,
            opacity,
            transform: [{ translateY }],
          },
          Platform.OS === 'web' ? { boxShadow: `0 8px 24px ${theme.shadow}` } : styles.nativeShadow,
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${activeToast.title}. ${activeToast.message}`}
          onPress={handleOpen}
          style={styles.pressable}>
          <View style={styles.iconSlot}>
            {isProcessing ? (
              <ActivityIndicator size="small" color={accentColor} />
            ) : (
              <SymbolView
                name={{ ios: tone.ios, android: tone.android, web: tone.android }}
                size={22}
                tintColor={accentColor}
              />
            )}
          </View>
          <View style={styles.copy}>
            <ThemedText type="smallBold" numberOfLines={1}>
              {activeToast.title}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={Typography.caption} numberOfLines={2}>
              {activeToast.message}
            </ThemedText>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss notification"
          hitSlop={8}
          onPress={() => dismissToast(activeToast.eventKey)}
          style={styles.close}>
          <SymbolView
            name={{ ios: 'xmark', android: 'close', web: 'close' }}
            size={18}
            tintColor={theme.textSecondary}
          />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    zIndex: 1000,
    alignItems: 'center',
  },
  banner: {
    width: '100%',
    maxWidth: 460,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 4,
    overflow: 'hidden',
  },
  nativeShadow: {
    shadowOpacity: 1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  pressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 8,
  },
  iconSlot: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  close: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: 4,
  },
});
