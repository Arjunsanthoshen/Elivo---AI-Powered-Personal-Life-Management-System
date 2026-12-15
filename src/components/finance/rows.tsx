import { Pressable, StyleSheet, View } from 'react-native';

import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

import { dateLabel, money, type PlannedExpense, type Transaction } from './model';

export function FinanceRow({ name, detail, amount, kind, onPress }: {
  name: string; detail: string; amount: number; kind: 'Income' | 'Expense' | 'Planned'; onPress: () => void;
}) {
  const theme = useTheme();
  const color = kind === 'Income' ? 'success' : kind === 'Expense' ? 'error' : 'accent';
  const sign = kind === 'Income' ? '+' : kind === 'Expense' ? '−' : '';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${detail}, ${kind}, ${money(amount)}`} onPress={onPress}
      style={({ pressed }) => [styles.row, { borderColor: theme.divider }, pressed && styles.pressed]}>
      <View style={[styles.icon, { backgroundColor: theme.tile }]}>
        {kind === 'Planned'
          ? <Glyph ios="calendar" icon="calendar_today" size={19} />
          : <Glyph ios={kind === 'Income' ? 'arrow.down.left' : 'arrow.up.right'} icon={kind === 'Income' ? 'south_west' : 'north_east'} size={19} color={theme[color]} />}
      </View>
      <View style={styles.description}>
        <ThemedText type="smallBold">{name}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">{detail}</ThemedText>
      </View>
      <ThemedText type="smallBold" themeColor={color} style={styles.amount}>{sign}{money(amount)}</ThemedText>
    </Pressable>
  );
}

export function TransactionRow({ item, edit }: { item: Transaction; edit: () => void }) {
  return <FinanceRow name={item.name} detail={item.category + ' · ' + item.source} amount={item.amount} kind={item.kind} onPress={edit} />;
}

export function PlannedRow({ item, date, edit }: { item: PlannedExpense; date: string; edit: () => void }) {
  return <FinanceRow name={item.name} detail={dateLabel(date)} amount={item.amount} kind="Planned" onPress={edit} />;
}

const styles = StyleSheet.create({
  row: { minHeight: 58, paddingVertical: 8, gap: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  pressed: { opacity: 0.65 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  description: { flex: 1, minWidth: 0 },
  amount: { textAlign: 'right', flexShrink: 1, maxWidth: '43%' },
});
