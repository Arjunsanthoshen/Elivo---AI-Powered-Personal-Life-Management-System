import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { usePreferences } from '@/components/dashboard/preferences';
import { formatDocumentFieldLabel } from '@/components/documents/data';
import { ModuleScreen } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { useCardStyle } from '@/hooks/use-card-style';
import { loadReconciliation, needsDecision, type ReconciliationProposal } from './reconciliation';
import { ProfileHeading, ProfileStatus } from './ui';

export function DetectedReview() {
  const owner = useSession().session?.user.id;
  const { prefs } = usePreferences();
  const card = useCardStyle();
  const [suggestions, setSuggestions] = useState<ReconciliationProposal[]>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    if (owner && prefs.suggestions) {
      setSuggestions(undefined); setError(undefined);
      void loadReconciliation(owner).then(result => { if (active) setSuggestions(result.suggestions); },
        (e) => { if (active) setError(e instanceof Error ? e.message : 'Couldn’t load detected information. Try again.'); });
    }
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Retry counter intentionally reloads the focused screen.
  }, [owner, prefs.suggestions, attempt]));
  const matching = (suggestions ?? []).filter(item => item.state === 'matching').length;
  const byDocument = new Map<string, ReconciliationProposal[]>();
  for (const item of suggestions ?? []) {
    if (!needsDecision(item.state)) continue;
    byDocument.set(item.document_id, [...(byDocument.get(item.document_id) ?? []), item]);
  }
  return <ModuleScreen>
    <ProfileHeading detected />
    {!prefs.suggestions ? <ThemedText themeColor="textSecondary">Detected information suggestions are disabled in Settings.</ThemedText> : <>
      <ProfileStatus loading={!suggestions && !error} error={error} retry={() => setAttempt(value => value + 1)} />
      {!!matching && <ThemedText type="small" themeColor="success">{matching} extracted {matching === 1 ? 'value matches' : 'values match'} your profile.</ThemedText>}
      {suggestions && !byDocument.size && <View style={[card, { padding: 14, gap: 6 }]}><ThemedText type="smallBold">No new information to review</ThemedText></View>}
      {[...byDocument].map(([documentId, items]) => <View key={documentId} style={[card, { padding: 14, gap: 8 }]}>
        <ThemedText type="smallBold">{items[0].source}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">{items.length} {items.length === 1 ? 'field' : 'fields'} to review · {items.map(item => formatDocumentFieldLabel(item.field_name)).join(', ')}</ThemedText>
        {items.some(item => item.state === 'conflict' || item.competing) && <ThemedText type="small" themeColor="warning">Conflicting information</ThemedText>}
        <Button label="Review Document" onPress={() => router.push({ pathname: '/documents/review', params: { id: documentId } })} />
      </View>)}
    </>}
  </ModuleScreen>;
}
