import { router } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { dateLabel, monthStart, occurrence } from '@/components/finance/model';
import { PlannedRow } from '@/components/finance/rows';
import { useFinance } from '@/components/finance/store';
import { Calendar, FinanceScreen, Heading, MonthSelector, Panel, StatusMessage } from '@/components/finance/ui';

export default function FutureExpenses() {
  const { data, status } = useFinance();
  const [month, setMonth] = useState(() => monthStart(new Date()));
  const [selected, setSelected] = useState<string>();
  const monthItems = data.planned.flatMap((item) => {
    const date = occurrence(item, month);
    return date ? [{ item, date }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
  const visible = selected ? monthItems.filter(({ date }) => date === selected) : monthItems;

  return (
    <FinanceScreen title="Future Expenses"
      footer={<Button label="+ Add Future Expense" disabled={status !== 'ready'} onPress={() => router.push({ pathname: '/finance/planned', params: { date: selected } })} />}>
      <Panel>
        <MonthSelector month={month} change={(next) => { setMonth(next); setSelected(undefined); }} />
        <Calendar month={month} selected={selected} marked={monthItems.map(({ date }) => date)}
          select={(date) => setSelected((previous) => previous === date ? undefined : date)} />
      </Panel>
      <Heading>{selected ? dateLabel(selected) : 'Planned this month'}</Heading>
      {selected && <Button label="Show whole month" variant="outline" onPress={() => setSelected(undefined)} />}
      {visible.length ? <Panel>
        {visible.map(({ item, date }) => <PlannedRow key={item.id} item={item} date={date}
          edit={() => router.push({ pathname: '/finance/planned', params: { id: item.id } })} />)}
      </Panel> : <StatusMessage error={status === 'error'} text={status === 'loading' ? 'Loading planned expenses…' : status === 'error' ? 'Planned expenses could not be loaded.' : 'No planned expenses for this selection.'} />}
    </FinanceScreen>
  );
}
