import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { formatDocumentFieldLabel, isDateDocumentField } from '@/components/documents/data';
import { ThemedText } from '@/components/themed-text';
import { useCardStyle } from '@/hooks/use-card-style';
import { formatDisplayDate } from '@/lib/date';
import { loadTrustedItems, type TrustedItem } from './reconciliation';

export function TrustedItems({ familyId }: { familyId?: string }) {
  const owner = useSession().session?.user.id;
  const card = useCardStyle();
  const [items, setItems] = useState<TrustedItem[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    setError(false); setItems(undefined);
    if (owner) void loadTrustedItems(owner, familyId).then(result => { if (active) setItems(result); }, () => { if (active) setError(true); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Retry counter intentionally reloads the focused screen.
  }, [owner, familyId, attempt]));
  if (error) return <View style={[card, { padding: 12, gap: 6 }]}><ThemedText themeColor="error">Couldn’t load accepted information.</ThemedText><Button label="Retry" variant="outline" onPress={() => setAttempt(value => value + 1)} /></View>;
  if (!items?.length) return null;
  const current = items.filter(item => !item.historical);
  const history = items.filter(item => item.historical);
  return <View style={[card, { padding: 14, gap: 8 }]}>
    <ThemedText type="smallBold">Accepted Document Information</ThemedText>
    {[...current, ...(showHistory ? history : [])].map(item => <View key={item.id} style={{ gap: 3 }}>
      <ThemedText type="smallBold">{formatDocumentFieldLabel(item.field_name)}{item.historical ? ' · Historical' : ''}</ThemedText>
      <ThemedText>{isDateDocumentField(item.field_name, item.value) ? formatDisplayDate(item.value, item.value) : item.value}</ThemedText>
      {!!item.context && <ThemedText type="small" themeColor="textSecondary">{item.context}</ThemedText>}
    </View>)}
    {!!history.length && <Button label={showHistory ? 'Hide Historical Values' : 'Show Historical Values'} variant="outline" onPress={() => setShowHistory(value => !value)} />}
  </View>;
}
