import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { Controls } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const actions = [
  { key: 'share', label: 'Share', ios: 'square.and.arrow.up', icon: 'share' },
  { key: 'download', label: 'Download', ios: 'arrow.down.to.line', icon: 'download' },
  { key: 'review', label: 'Review extracted information', ios: 'text.viewfinder', icon: 'document_scanner' },
  { key: 'reprocess', label: 'Reprocess document', ios: 'arrow.clockwise', icon: 'refresh' },
  { key: 'edit', label: 'Edit document', ios: 'pencil', icon: 'edit' },
  { key: 'delete', label: 'Delete document', ios: 'trash', icon: 'delete' },
] as const;
export type ViewerAction = (typeof actions)[number]['key'];

export function ViewerMenu({ top, close, select, canDelete, canReprocess = canDelete }: {
  top: number;
  close: () => void;
  select: (action: ViewerAction) => void;
  canDelete: boolean;
  canReprocess?: boolean;
}) {
  const theme = useTheme();
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => subscription.remove();
  }, [close]));

  return (
    <View style={styles.overlay}>
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss document actions" onPress={close} style={StyleSheet.absoluteFill} />
      <View pointerEvents="box-none" style={[styles.anchor, { top }]}>
        <View accessibilityViewIsModal onAccessibilityEscape={close} style={[styles.menu, { backgroundColor: theme.card, borderColor: theme.divider, shadowColor: theme.shadow }]}>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ paddingVertical: 4 }}>
            {actions.map(action => {
              const danger = action.key === 'delete';
              const disabled = (danger && !canDelete) || (action.key === 'reprocess' && !canReprocess);
              return (
                <Pressable
                  key={action.key}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => { close(); select(action.key); }}
                  style={({ pressed }) => [styles.item, danger && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.divider, marginTop: 4, paddingTop: 10 }, pressed && { backgroundColor: theme.backgroundElement }, disabled && { opacity: 0.45 }]}>
                  <Glyph ios={action.ios} icon={action.icon} color={danger ? theme.error : theme.icon} size={22} />
                  <ThemedText type="small" themeColor={danger ? 'error' : 'text'} style={{ flex: 1 }}>{action.label}</ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 20 },
  anchor: { position: 'absolute', left: 12, right: 12, bottom: 8, alignItems: 'flex-end' },
  menu: {
    width: '100%', maxWidth: 304, maxHeight: '100%', flexShrink: 1,
    borderRadius: Controls.radius, borderWidth: StyleSheet.hairlineWidth,
    elevation: 9, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 1, shadowRadius: 14,
  },
  item: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 10 },
});
