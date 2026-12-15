import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useFamily } from '@/components/family/store';
import { FamilyCard, FamilyHero, FamilyScreen, FamilyInfoCard, SimpleDetailModal } from '@/components/family/ui';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';

export default function FamilyDocumentsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, documentsByMember } = useFamily();
  const [selected, setSelected] = useState<{ title: string; detail: string } | null>(null);
  const member = getMember(id);
  if (!member) return <FamilyScreen back><ThemedText style={Typography.heading}>Family member not found.</ThemedText></FamilyScreen>;
  const documents = documentsByMember[member.id] ?? [];
  return (
    <FamilyScreen back>
      <FamilyHero title="Documents" subtitle={`${member.name}’s family documents`} icon="▤" />
      {documents.length ? (
        <FamilyCard>
          {documents.map((document) => (
            <FamilyInfoCard key={document.id} icon="▤" title={document.title} subtitle={document.subtitle} onPress={() => setSelected(document)} />
          ))}
        </FamilyCard>
      ) : (
        <View style={{ alignItems: 'center', padding: 24 }}><ThemedText themeColor="textSecondary">No family documents yet.</ThemedText></View>
      )}
      <ThemedText themeColor="textSecondary" style={{ ...Typography.caption, textAlign: 'center' }}>Sample entries for this family profile only.</ThemedText>
      <SimpleDetailModal visible={!!selected} title={selected?.title ?? ''} detail={selected?.detail ?? ''} onClose={() => setSelected(null)} />
    </FamilyScreen>
  );
}
