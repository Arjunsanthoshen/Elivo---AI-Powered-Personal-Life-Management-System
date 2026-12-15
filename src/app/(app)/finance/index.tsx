import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/button';
import { ExpenseChart } from '@/components/finance/chart';
import { dateKey, money, monthStart, nextOccurrence } from '@/components/finance/model';
import { PlannedRow } from '@/components/finance/rows';
import { useFinance } from '@/components/finance/store';
import { FinanceScreen, Heading, MonthSelector, Panel, StatusMessage } from '@/components/finance/ui';
import { ThemedText } from '@/components/themed-text';

export default function FinanceOverview() {
  const { data, status } = useFinance();
  const [month, setMonth] = useState(() => monthStart(new Date()));
  const currentMonth = dateKey(month).slice(0, 7);
  const transactions = data.transactions.filter((item) => item.date.slice(0, 7) === currentMonth);
  const expenses = transactions.filter((item) => item.kind === 'Expense');
  const expenseTotal = expenses.reduce((sum, item) => sum + item.amount, 0);
  const incomeTotal = transactions.reduce((sum, item) => sum + (item.kind === 'Income' ? item.amount : 0), 0);
  const savings = incomeTotal - expenseTotal;
  const today = dateKey(new Date());
  const upcoming = data.planned.flatMap((item) => {
    const date = nextOccurrence(item, today);
    return date ? [{ item, date }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);

  return (
    <FinanceScreen title="Finance Overview">
      <MonthSelector month={month} change={setMonth} />
      {status !== 'ready' ? (
        <StatusMessage error={status === 'error'} text={status === 'loading' ? 'Loading finances…' : 'Saved finances could not be loaded.'} />
      ) : <>
        <Panel>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <View style={{ flex: 1 }}>
              <ThemedText type="small">Total income</ThemedText>
              <ThemedText type="smallBold" themeColor="success">{money(incomeTotal)}</ThemedText>
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText type="small">Total expenses</ThemedText>
              <ThemedText type="smallBold" themeColor="error">{money(expenseTotal)}</ThemedText>
            </View>
          </View>
          <Heading>Expenses by category</Heading>
          <ExpenseChart transactions={expenses} total={expenseTotal} />
          {!expenseTotal && <StatusMessage text="No expenses recorded for this month." />}
          <ThemedText type="smallBold">Net savings</ThemedText>
          <ThemedText type="subtitle" themeColor={savings < 0 ? 'error' : 'success'}>{money(savings)}</ThemedText>
        </Panel>
        <Button label="+ Add Transaction" onPress={() => router.push('/finance/transaction')} />
        <Button label="Transaction History" variant="outline" onPress={() => router.push('/finance/history')} />
        <Panel>
          <Heading>Upcoming Expenses</Heading>
          {upcoming.length ? upcoming.map(({ item, date }) => <PlannedRow key={item.id} item={item} date={date}
            edit={() => router.push({ pathname: '/finance/planned', params: { id: item.id } })} />)
            : <StatusMessage text="No upcoming planned payments." />}
          <Button label="View All" variant="outline" onPress={() => router.push('/finance/future')} />
        </Panel>
      </>}
    </FinanceScreen>
  );
}
