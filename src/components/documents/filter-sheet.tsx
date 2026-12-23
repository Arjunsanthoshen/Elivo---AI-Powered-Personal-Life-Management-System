import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { filters, type Filter } from './data';

export function CategoryFilterSheet({
  visible,
  selected,
  counts,
  onSelect,
  onClose,
}: {
  visible: boolean;
  selected: Filter;
  counts: Record<Filter, number>;
  onSelect: (filter: Filter) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close category filter"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.divider, shadowColor: theme.shadow }]}>
          <View style={styles.handleWrap}>
            <View style={[styles.handle, { backgroundColor: theme.divider }]} />
          </View>
          <View style={styles.header}>
            <ThemedText accessibilityRole="header" style={Typography.heading}>Filter by category</ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              style={styles.closeBtn}>
              <Glyph ios="xmark" icon="close" size={20} color={theme.textSecondary} />
            </Pressable>
          </View>
          <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={styles.list}>
            {filters.map((option) => {
              const active = option === selected;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${option}, ${counts[option]} ${counts[option] === 1 ? 'document' : 'documents'}`}
                  onPress={() => {
                    onSelect(option);
                    onClose();
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    { borderColor: theme.divider },
                    active && { backgroundColor: theme.tile },
                    pressed && { opacity: 0.78 },
                  ]}>
                  <ThemedText style={[Typography.body, { flex: 1, fontWeight: active ? '700' : '400' }]} themeColor={active ? 'accent' : 'text'}>
                    {option}
                  </ThemedText>
                  <ThemedText style={Typography.caption} themeColor={active ? 'accent' : 'textSecondary'}>
                    {counts[option]}
                  </ThemedText>
                  {active && <Glyph ios="checkmark" icon="check" size={18} color={theme.accent} />}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: Controls.radius + 8,
    borderTopRightRadius: Controls.radius + 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: Spacing.four,
    elevation: 10,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 1,
    shadowRadius: 16,
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  list: {
    paddingHorizontal: Spacing.two,
    gap: 2,
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    borderRadius: Controls.radius,
  },
});
