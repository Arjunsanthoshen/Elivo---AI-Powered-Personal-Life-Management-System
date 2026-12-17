import { router } from 'expo-router';
import { View } from 'react-native';

import { Button } from '@/components/button';
import { useGoals } from '@/components/goals/store';
import { GoalCard, GoalHero, GoalScreen } from '@/components/goals/ui';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function SavingsGoalsScreen() {
  const { goals } = useGoals();
  const theme = useTheme();
  return (
    <GoalScreen bottomNav>
      <GoalHero title="My Savings Goals" subtitle="Set goals, save steadily, and achieve your dreams." />
      <View style={{ gap: 12 }}>
        {goals.map((goal) => (
          <GoalCard key={goal.id} goal={goal} onPress={() => router.push({ pathname: '/goals/[id]', params: { id: goal.id } })} />
        ))}
        {!goals.length && (
          <View style={{ alignItems: 'center', padding: 24, gap: 8 }}>
            <ThemedText accessibilityRole="header" style={Typography.heading}>Start with a goal</ThemedText>
            <ThemedText themeColor="textSecondary" style={{ textAlign: 'center' }}>Create a savings goal and track your progress here.</ThemedText>
          </View>
        )}
      </View>
      <Button label="＋ Create a New Goal" variant="outline" onPress={() => router.push('/goals/create')} />
      <ThemedText themeColor="textSecondary" style={[Typography.caption, { textAlign: 'center', color: theme.textSecondary }]}>
        Small steps add up to big milestones.
      </ThemedText>
    </GoalScreen>
  );
}
