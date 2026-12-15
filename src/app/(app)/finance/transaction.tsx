import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { FinanceEditor, InputError } from '@/components/finance/editor';
import { categories, dateKey, type Kind, newId, parseAmount, sources, type Transaction } from '@/components/finance/model';
import { useFinance } from '@/components/finance/store';
import { Choice, DateField, Field, FinanceScreen, StatusMessage } from '@/components/finance/ui';
import { ThemedText } from '@/components/themed-text';

const kinds: Kind[] = ['Income', 'Expense'];

export default function TransactionScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, status } = useFinance();
  const item = data.transactions.find((entry) => entry.id === id);
  if (status === 'ready' && (!id || item)) return <TransactionEditor key={id ?? 'new'} item={item} />;
  return <FinanceScreen title={id ? 'Edit Transaction' : 'Add Transaction'}>
    <StatusMessage text={status === 'loading' ? 'Loading…' : 'Transaction unavailable.'} error={status !== 'loading'} />
  </FinanceScreen>;
}

function TransactionEditor({ item }: { item?: Transaction }) {
  const { update } = useFinance();
  const [kind, setKind] = useState<Kind>(item?.kind ?? 'Expense');
  const [name, setName] = useState(item?.name ?? '');
  const [amount, setAmount] = useState(item ? String(item.amount / 100) : '');
  const [category, setCategory] = useState(item?.category ?? categories.Expense[0]);
  const [date, setDate] = useState(item?.date ?? dateKey(new Date()));
  const [source, setSource] = useState<Transaction['source']>(item?.source ?? 'Manual');
  const [note, setNote] = useState(item?.note ?? '');

  async function save() {
    const paise = parseAmount(amount);
    if (!name.trim()) throw new InputError('Enter a transaction name.');
    if (!paise) throw new InputError('Enter an amount greater than zero with up to two decimal places.');
    const entry = { id: item?.id ?? newId(), kind, name: name.trim(), amount: paise, category, date, source, note: note.trim() };
    await update((previous) => ({ ...previous, transactions: [entry, ...previous.transactions.filter(({ id }) => id !== entry.id)] }));
  }

  return (
    <FinanceEditor title={item ? 'Edit Transaction' : 'Add Transaction'} save={save} deleteLabel="Delete transaction"
      remove={item && (() => update((previous) => ({ ...previous, transactions: previous.transactions.filter(({ id }) => id !== item.id) })))}>
      <Choice label="Type" value={kind} options={kinds} onChange={(next) => { setKind(next); setCategory(categories[next][0]); }} />
      <Field label="Amount (₹)" placeholder="0.00" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} maxLength={12} />
      <Field label="Transaction name" value={name} onChangeText={setName} maxLength={80} />
      <Choice label="Category" value={category} options={categories[kind]} onChange={setCategory} />
      <Choice label="Source" value={source} options={sources} onChange={setSource} />
      <DateField label="Transaction date" value={date} change={setDate} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={100} multiline style={{ minHeight: 76 }} />
      <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'right' }}>{note.length} / 100</ThemedText>
    </FinanceEditor>
  );
}
