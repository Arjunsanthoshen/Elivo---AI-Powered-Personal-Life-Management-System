import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/components/button';
import { useFamily } from '@/components/family/store';
import { FamilyHero, FamilyScreen } from '@/components/family/ui';
import { DocumentStatus, FileRow } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';

export default function FamilyDocumentsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, documentsForMember, remoteLoading, remoteError, refresh } = useFamily();
  const { loading, error, refresh: refreshVault } = useVault();
  const member = getMember(id);
  if (!member) return <FamilyScreen back><DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />{!remoteLoading && !remoteError && <ThemedText style={Typography.heading}>Family member not found.</ThemedText>}</FamilyScreen>;
  const documents = documentsForMember(member.id);
  return <FamilyScreen back>
    <FamilyHero title="Documents" subtitle={`${member.name}’s family documents`} icon="▤" />
    {/^[0-9a-f-]{36}$/i.test(member.id) && <Button label="Add Document" onPress={() => router.push({ pathname: '/documents/upload', params: { familyProfileId: member.id } })} />}
    <DocumentStatus loading={loading} error={error} retry={() => void refreshVault()} />
    {documents.length > 0 ? <View style={{ gap: 8 }}>
      {documents.map(document => <FileRow key={document.id} file={document} onPress={() => router.push({ pathname: '/documents/viewer', params: { id: document.id } })} />)}
    </View> : !loading && !error && <View style={{ alignItems: 'center', padding: 24 }}><ThemedText themeColor="textSecondary">No family documents yet.</ThemedText></View>}
  </FamilyScreen>;
}
