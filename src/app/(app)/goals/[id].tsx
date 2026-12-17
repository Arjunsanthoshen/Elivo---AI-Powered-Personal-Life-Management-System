import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button } from '@/components/button';
import { formatGoalDate, formatMoney } from '@/components/goals/data';
import { useGoals } from '@/components/goals/store';
import { ActivityModal, GoalHero, GoalInfoRow, GoalProgress, GoalScreen, GoalSection, SavingsModal } from '@/components/goals/ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function GoalDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getGoal, addSavings } = useGoals();
  const theme = useTheme();
  const [addOpen, setAddOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const goal = getGoal(id);

  if (!goal) {
    return (
      <GoalScreen back>
        <View style={{ alignItems: 'center', paddingTop: Spacing.five, gap: Spacing.two }}>
          <ThemedText accessibilityRole="header" style={Typography.heading}>Goal not found</ThemedText>
          <ThemedText themeColor="textSecondary">This goal may have been removed.</ThemedText>
          <Button label="Back to Goals" onPress={() => router.replace('/goals')} />
        </View>
      </GoalScreen>
    );
  }

  const percent = goal.target > 0 ? Math.min(100, Math.round((goal.saved / goal.target) * 100)) : 0;
  const remaining = Math.max(0, goal.target - goal.saved);

  return (
    <GoalScreen back>
      <GoalHero title={goal.name} subtitle={`Your savings progress toward ${goal.name.toLowerCase()}.`} icon={goal.icon} />
      <GoalSection>
        <View style={styles.amountRow}>
          <ThemedText style={styles.saved}>{formatMoney(goal.saved)}</ThemedText>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>of {formatMoney(goal.target)}</ThemedText>
          <View style={[styles.percentBadge, { backgroundColor: theme.tile }]}><ThemedText themeColor="accent" style={styles.percent}>{percent}%</ThemedText></View>
        </View>
        <GoalProgress saved={goal.saved} target={goal.target} />
        <View style={[styles.divider, { backgroundColor: theme.divider }]} />
        <View style={styles.infoRow}>
          <GoalInfoRow icon="₹" label="Remaining" value={formatMoney(remaining)} />
          <View style={[styles.separator, { backgroundColor: theme.divider }]} />
          <GoalInfoRow icon="▦" label="Target date" value={formatGoalDate(goal.targetDate)} />
        </View>
      </GoalSection>
      <Button label="＋ Add Savings" onPress={() => setAddOpen(true)} />
      <Pressable accessibilityRole="button" onPress={() => setActivityOpen(true)}>
        <GoalSection>
          <View style={styles.activityHeading}>
            <View style={[styles.activityIcon, { backgroundColor: theme.tile }]}><ThemedText style={styles.activityEmoji}>◷</ThemedText></View>
            <View style={styles.activityCopy}>
              <ThemedText style={styles.activityTitle}>Goal Activity</ThemedText>
              <ThemedText themeColor="textSecondary" style={Typography.caption}>View your savings history.</ThemedText>
            </View>
            <ThemedText themeColor="accent" style={styles.arrow}>›</ThemedText>
          </View>
        </GoalSection>
      </Pressable>
      <SavingsModal
        visible={addOpen}
        remaining={remaining}
        onClose={() => setAddOpen(false)}
        onSave={(amount) => {
          if (amount > remaining) return `Add no more than ${formatMoney(remaining)}.`;
          return addSavings(goal.id, amount) ? null : 'Could not add this savings amount.';
        }}
      />
      <ActivityModal goal={goal} visible={activityOpen} onClose={() => setActivityOpen(false)} />
    </GoalScreen>
  );
}

const styles = {
  amountRow: { flexDirection: 'row' as const, alignItems: 'baseline' as const, gap: 5 },
  saved: { ...Typography.heading, fontSize: 24, lineHeight: 30 },
  percentBadge: { marginLeft: 'auto' as const, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  percent: { ...Typography.caption, fontWeight: '700' as const },
  divider: { height: 1, marginVertical: Spacing.one },
  infoRow: { flexDirection: 'row' as const, alignItems: 'center' as const },
  separator: { width: 1, height: 54 },
  activityHeading: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: Spacing.two },
  activityIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center' as const, justifyContent: 'center' as const },
  activityEmoji: { fontSize: 23 },
  activityCopy: { flex: 1 },
  activityTitle: { ...Typography.body, fontWeight: '700' as const },
  arrow: { fontSize: 28, lineHeight: 32 },
};
