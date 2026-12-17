import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { useFamily } from '@/components/family/store';
import { FamilyCard, FamilyHero, FamilyScreen } from '@/components/family/ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function FamilyHealthRecordsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, healthByMember } = useFamily();
  const theme = useTheme();
  const member = getMember(id);
  if (!member) return <FamilyScreen back><ThemedText style={Typography.heading}>Family member not found.</ThemedText></FamilyScreen>;
  const sections = healthByMember[member.id] ?? [];
  return (
    <FamilyScreen back>
      <FamilyHero title="Health Records" subtitle={`${member.name}’s family health summary`} icon="♡" />
      <ThemedText style={{ ...Typography.caption, color: theme.warning, textAlign: 'center' }}>Demo information only. These sample entries are not medical records or medical advice.</ThemedText>
      {sections.length ? sections.map((section) => (
        <FamilyCard key={section.title}>
          <ThemedText style={Typography.button}>{section.title}</ThemedText>
          <View style={{ gap: Spacing.two }}>
            {section.details.map((detail) => <ThemedText key={detail} themeColor="textSecondary">{detail}</ThemedText>)}
          </View>
        </FamilyCard>
      )) : <ThemedText themeColor="textSecondary">No sample health information is available.</ThemedText>}
    </FamilyScreen>
  );
}
