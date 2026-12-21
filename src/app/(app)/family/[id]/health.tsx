import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useFamily } from '@/components/family/store';
import { FamilyHero, FamilyScreen } from '@/components/family/ui';
import { DocumentStatus, FileRow } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';

export default function FamilyHealthRecordsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getMember, healthForMember, remoteLoading, remoteError, refresh } = useFamily();
  const { loading, error, refresh: refreshVault } = useVault();
  const member = getMember(id);
  if (!member) return <FamilyScreen back><DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />{!remoteLoading && !remoteError && <ThemedText style={Typography.heading}>Family member not found.</ThemedText>}</FamilyScreen>;
  const documents = healthForMember(member.id);
  return <FamilyScreen back>
    <FamilyHero title="Health Records" subtitle={`${member.name}’s uploaded health records`} icon="♡" />
    <DocumentStatus loading={loading} error={error} retry={() => void refreshVault()} />
    {documents.length > 0 ? <View style={{ gap: 8 }}>{documents.map(document => <FileRow key={document.id} file={document} onPress={() => router.push({ pathname: '/documents/viewer', params: { id: document.id } })} />)}</View> : !loading && !error && <View style={{ alignItems: 'center', padding: 24 }}><ThemedText themeColor="textSecondary">No health records yet.</ThemedText></View>}
    {!!documents.length && <ThemedText themeColor="textSecondary" type="small">Open a report to view the document and its available extracted information.</ThemedText>}
  </FamilyScreen>;
}
