import { router } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { categories, dateLabel, sources } from '@/components/finance/model';
import { TransactionRow } from '@/components/finance/rows';
import { useFinance } from '@/components/finance/store';
import { Choice, FinanceScreen, Heading, Panel, StatusMessage } from '@/components/finance/ui';

const categoryOptions = ['All categories', ...new Set([...categories.Income, ...categories.Expense])];
const sourceOptions = ['All sources', ...sources];

export default function TransactionHistory() {
  const { data, status } = useFinance();
  const [category, setCategory] = useState('All categories');
  const [source, setSource] = useState('All sources');
  const filtered = data.transactions.filter((item) =>
    (category === 'All categories' || item.category === category)
    && (source === 'All sources' || item.source === source));
  const days = [...new Set(filtered.map((item) => item.date))].sort().reverse();

  return (
    <FinanceScreen title="Transaction History"
      footer={<Button label="+ Add Transaction" disabled={status !== 'ready'} onPress={() => router.push('/finance/transaction')} />}>
      <Choice label="Category" value={category} options={categoryOptions} onChange={setCategory} />
      <Choice label="Source" value={source} options={sourceOptions} onChange={setSource} />
      {!days.length && <StatusMessage error={status === 'error'}
        text={status === 'loading' ? 'Loading transactions…' : status === 'error' ? 'Transactions could not be loaded.' : 'No transactions match these filters.'} />}
      {days.map((date) => <Panel key={date}>
        <Heading>{dateLabel(date)}</Heading>
        {filtered.filter((item) => item.date === date).map((item) => <TransactionRow key={item.id} item={item}
          edit={() => router.push({ pathname: '/finance/transaction', params: { id: item.id } })} />)}
      </Panel>)}
    </FinanceScreen>
  );
}
