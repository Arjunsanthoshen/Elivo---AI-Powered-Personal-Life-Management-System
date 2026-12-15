import { StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { money, type Transaction, categories } from './model';

const palette = ['#16897D', '#4169D1', '#9F5ECB', '#D57A29', '#D44F72', '#4B8D35', '#64738B'];
const size = 150;
const center = size / 2;
const radius = 60;

export function ExpenseChart({ transactions, total }: { transactions: Transaction[]; total: number }) {
  const theme = useTheme();
  const grouped = new Map<string, number>();
  for (const item of transactions) grouped.set(item.category, (grouped.get(item.category) ?? 0) + item.amount);
  let cumulative = 0;
  const segments = [...grouped].map(([category, amount]) => {
    const percent = (amount / total) * 100;
    cumulative += percent;
    return { category, amount, percent, end: cumulative, color: palette[categories.Expense.findIndex((item) => item === category)] ?? palette[6] };
  });

  return (
    <>
      <View accessible accessibilityLabel={'Expense chart. Total ' + money(total)} style={styles.chart}>
        {Array.from({ length: 180 }, (_, index) => {
          const angle = index * Math.PI / 90;
          const segment = segments.find((item) => index * 100 / 180 < item.end);
          return <View key={index} style={[styles.arc, {
            left: center + radius * Math.sin(angle) - 1.5,
            top: center - radius * Math.cos(angle) - 9,
            transform: [{ rotate: angle + 'rad' }],
            backgroundColor: segment?.color ?? theme.divider,
          }]} />;
        })}
        <ThemedText type="smallBold" style={styles.chartLabel}>Expenses</ThemedText>
      </View>
      {segments.map(({ category, amount, percent, color }) => (
        <View key={category} style={styles.legend}>
          <View style={[styles.swatch, { backgroundColor: color }]} />
          <ThemedText type="smallBold" style={styles.name}>{category}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">{money(amount)} · {percent.toFixed(1)}%</ThemedText>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  chart: { width: size, height: size, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  arc: { position: 'absolute', width: 3, height: 18 },
  chartLabel: { zIndex: 1 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 10, height: 10, borderRadius: 5 },
  name: { flex: 1 },
});
