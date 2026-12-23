import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/button';
import { formatMoneyInput, parseGoalDate } from '@/components/goals/data';
import { useGoals } from '@/components/goals/store';
import { GoalField, GoalHero, GoalScreen } from '@/components/goals/ui';

type Errors = Partial<Record<'name' | 'target' | 'saved' | 'date', string>>;

export default function CreateSavingsGoalScreen() {
  const { createGoal } = useGoals();
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [saved, setSaved] = useState('');
  const [date, setDate] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  function submit() {
    if (saving) return;
    const targetAmount = Number(target.replace(/,/g, ''));
    const savedAmount = saved.trim() ? Number(saved.replace(/,/g, '')) : 0;
    const parsedDate = parseGoalDate(date);
    const nextErrors: Errors = {};
    if (!name.trim()) nextErrors.name = 'Enter a name for your goal.';
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) nextErrors.target = 'Enter a target amount greater than zero.';
    if (!Number.isFinite(savedAmount) || savedAmount < 0) nextErrors.saved = 'Current savings cannot be negative.';
    if (Number.isFinite(targetAmount) && targetAmount > 0 && savedAmount > targetAmount) {
      nextErrors.saved = 'Current savings cannot exceed your target amount.';
    }
    if (!parsedDate) nextErrors.date = 'Enter a valid date as DD-MM-YYYY.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length || !parsedDate) return;

    setSaving(true);
    const normalizedName = name.trim();
    const icon = /trip|travel|holiday/i.test(normalizedName) ? '✈️' : /phone|mobile/i.test(normalizedName) ? '📱' : '🎯';
    const goal = createGoal({ name: normalizedName, icon, target: targetAmount, saved: savedAmount, targetDate: parsedDate });
    router.replace({ pathname: '/goals/[id]', params: { id: goal.id } });
  }

  return (
    <GoalScreen back>
      <GoalHero title="Create Savings Goal" subtitle="Define your goal details and start saving." icon="📱" />
      <View style={{ gap: 14 }}>
        <GoalField label="Goal Name" icon="◎" value={name} onChangeText={(value) => { setName(value); setErrors((current) => ({ ...current, name: undefined })); }} placeholder="e.g. New Phone" error={errors.name} maxLength={50} />
        <GoalField label="Target Amount" icon="₹" value={target} onChangeText={(value) => { setTarget(formatMoneyInput(value)); setErrors((current) => ({ ...current, target: undefined })); }} placeholder="e.g. 24,000" keyboardType="numeric" error={errors.target} />
        <GoalField label="Target Date" icon="▦" value={date} onChangeText={(value) => { setDate(value); setErrors((current) => ({ ...current, date: undefined })); }} placeholder="DD-MM-YYYY (e.g. 30-06-2027)" keyboardType="numeric" error={errors.date} maxLength={10} />
        <GoalField label="Current Savings" icon="◉" value={saved} onChangeText={(value) => { setSaved(formatMoneyInput(value)); setErrors((current) => ({ ...current, saved: undefined })); }} placeholder="e.g. 8,000" keyboardType="numeric" error={errors.saved} />
      </View>
      <Button label={saving ? 'Creating…' : 'Create Goal'} onPress={submit} disabled={saving} />
    </GoalScreen>
  );
}
