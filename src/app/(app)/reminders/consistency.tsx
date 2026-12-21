import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { type DocumentField } from '@/components/documents/data';
import { listCityFields } from '@/components/documents/service';
import { DocumentStatus } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { Icon, ModuleScreen, styles } from '@/components/module-screen';
import { openFile } from '@/components/reminders/ui';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';

export default function Consistency() {
  const { session } = useSession(); const userId = session?.user.id;
  const { files, refresh } = useVault();
  const [fields, setFields] = useState<DocumentField[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState<string>();
  const card = useCardStyle();
  const load = useCallback(() => {
    if (!userId) return;
    let active = true; void refresh();
    setLoading(true); setError(undefined);
    void listCityFields(userId).then(rows => { if (active) setFields(rows); }, () => { if (active) setError('Couldn’t load detected document fields.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, refresh]);
  useFocusEffect(load);
  const sources = files.filter(file => !file.family_profile_id).flatMap(file => {
    const field = fields.find(item => item.document_id === file.id);
    return field ? [{ file, value: field.normalized_value || field.field_value }] : [];
  });
  const mismatch = new Set(sources.map(item => item.value.trim().toLowerCase())).size > 1;
  return <ModuleScreen hero="consistency">
    <DocumentStatus loading={loading} error={error} retry={() => { load(); }} />
    {!loading && !error && sources.length < 2 && <ThemedText themeColor="textSecondary">At least two personal documents with detected city values are needed for a comparison.</ThemedText>}
    {sources.length >= 2 && <View style={[card, { padding: Spacing.three, gap: 8 }]}><ThemedText themeColor={mismatch ? 'error' : 'success'} style={Typography.heading}>{mismatch ? 'Mismatch Found' : 'City values match'}</ThemedText><ThemedText type="small">Compare the extracted city values across your documents.</ThemedText></View>}
    {sources.map(({file,value}) => <Pressable key={file.id} accessibilityRole="button" onPress={() => openFile(file.id)} style={[card,styles.row]}><FileTypeIcon mimeType={file.mime_type} name={file.name} storagePath={file.storage_path} /><View style={{flex:1,gap:4}}><ThemedText type="smallBold">{file.name}</ThemedText><ThemedText type="small">City · {value}</ThemedText></View><Icon name="open" color="accent" /></Pressable>)}
    <Button label="Refresh" variant="outline" onPress={() => { load(); }} />
  </ModuleScreen>;
}
