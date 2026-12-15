import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { FinanceEditor, InputError } from '@/components/finance/editor';
import { asDate, dateKey, newId, parseAmount, type PlannedExpense, reminders, repeats } from '@/components/finance/model';
import { useFinance } from '@/components/finance/store';
import { Choice, DateField, Field, FinanceScreen, StatusMessage } from '@/components/finance/ui';

export default function PlannedExpenseScreen() {
  const { id, date } = useLocalSearchParams<{ id?: string; date?: string }>();
  const { data, status } = useFinance();
  const item = data.planned.find((entry) => entry.id === id);
  const preselected = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && dateKey(asDate(date)) === date ? date : undefined;
  if (status === 'ready' && (!id || item)) return <PlannedEditor key={id ?? 'new'} item={item} preselected={preselected} />;
  return <FinanceScreen title={id ? 'Edit Future Expense' : 'Add Future Expense'}>
    <StatusMessage text={status === 'loading' ? 'Loading…' : 'Planned expense unavailable.'} error={status !== 'loading'} />
  </FinanceScreen>;
}

function PlannedEditor({ item, preselected }: { item?: PlannedExpense; preselected?: string }) {
  const { update } = useFinance();
  const [name, setName] = useState(item?.name ?? '');
  const [amount, setAmount] = useState(item ? String(item.amount / 100) : '');
  const [date, setDate] = useState(item?.date ?? preselected ?? dateKey(new Date()));
  const [repeat, setRepeat] = useState<PlannedExpense['repeat']>(item?.repeat ?? 'Never');
  const [reminder, setReminder] = useState<PlannedExpense['reminder']>(item?.reminder ?? 'On due date');

  async function save() {
    const paise = parseAmount(amount);
    if (!name.trim()) throw new InputError('Enter an expense name.');
    if (!paise) throw new InputError('Enter an expected cost greater than zero with up to two decimal places.');
    const entry = { id: item?.id ?? newId(), name: name.trim(), amount: paise, date, repeat, reminder };
    await update((previous) => ({ ...previous, planned: [entry, ...previous.planned.filter(({ id }) => id !== entry.id)] }));
  }

  return (
    <FinanceEditor title={item ? 'Edit Future Expense' : 'Add Future Expense'} save={save} deleteLabel="Delete future expense"
      remove={item && (() => update((previous) => ({ ...previous, planned: previous.planned.filter(({ id }) => id !== item.id) })))}>
      <Field label="Expense name" value={name} onChangeText={setName} maxLength={80} />
      <Field label="Expected cost (₹)" placeholder="0.00" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} maxLength={12} />
      <DateField label="Due date" value={date} change={setDate} />
      <Choice label="Repeat" value={repeat} options={repeats} onChange={setRepeat} />
      <Choice label="Reminder preference" value={reminder} options={reminders} onChange={setReminder} />
      <StatusMessage text="Reminder preferences are saved locally. Notifications are not scheduled." />
    </FinanceEditor>
  );
}
