import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { formatDocumentFieldLabel, isDateDocumentField } from '@/components/documents/data';
import { DocumentStatus } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { Icon, ModuleScreen, styles } from '@/components/module-screen';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { loadReconciliation, reconciliationLabels, type ReconciliationProposal } from '@/components/profile/reconciliation';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { formatDisplayDate } from '@/lib/date';

const display = (field: string, raw: string) => isDateDocumentField(field, raw) ? formatDisplayDate(raw, raw) : raw;

export default function Consistency() {
  const { session } = useSession(); const userId = session?.user.id;
  const { files, refresh } = useVault();
  const [proposals, setProposals] = useState<ReconciliationProposal[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const card = useCardStyle();
  useFocusEffect(useCallback(() => {
    if (!userId) return;
    let active = true; void refresh(); setLoading(true); setError(undefined);
    void loadReconciliation(userId).then(result => { if (active) setProposals(result.suggestions); }, () => { if (active) setError('Couldn’t check extracted information.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Retry counter intentionally reloads the focused screen.
  }, [userId, refresh, attempt]));
  const sources = proposals.filter(item => item.state === 'conflict' || item.state === 'historical' || item.competing);
  const conflicts = sources.filter(item => item.state === 'conflict');
  const competing = sources.some(item => item.competing);
  const attention = conflicts.length > 0 || competing;
  const matching = proposals.filter(item => item.state === 'matching').length;
  return <ModuleScreen hero="consistency">
    <DocumentStatus loading={loading} error={error} retry={() => setAttempt(value => value + 1)} />
    {!loading && !error && <View style={[card, { padding: Spacing.three, gap: 8 }]}>
      <ThemedText themeColor={attention ? 'error' : 'success'} style={Typography.heading}>{conflicts.length ? `${conflicts.length} conflicting ${conflicts.length === 1 ? 'value' : 'values'}` : competing ? 'Different document values' : 'No unresolved conflicts'}</ThemedText>
      <ThemedText type="small">{matching} matching {matching === 1 ? 'value' : 'values'} recognised against your trusted profile. Previously accepted values are retained as history.</ThemedText>
      {attention && <Button label="Review Information" onPress={() => router.push('/edit-information')} />}
    </View>}
    {!loading && !error && sources.map(item => {
      const file = files.find(file => file.id === item.document_id);
      return <Pressable key={item.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/documents/review', params: { id: item.document_id } })} style={[card, styles.row]}>
        {file && <FileTypeIcon mimeType={file.mime_type} name={file.name} storagePath={file.storage_path} />}
        <View style={{ flex: 1, gap: 4 }}>
          <ThemedText type="smallBold">{formatDocumentFieldLabel(item.field_name)} · {item.competing ? 'Competing new value' : reconciliationLabels[item.state]}</ThemedText>
          <ThemedText type="small">{display(item.field_name, item.value)}{item.current_value ? ` · Current: ${display(item.field_name, item.current_value)}` : ''}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">{item.source}</ThemedText>
        </View><Icon name="open" color="accent" />
      </Pressable>;
    })}
    <Button label="Refresh" variant="outline" onPress={() => setAttempt(value => value + 1)} />
  </ModuleScreen>;
}
