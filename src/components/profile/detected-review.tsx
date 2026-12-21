import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { usePreferences } from '@/components/dashboard/preferences';
import { ModuleScreen } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { useCardStyle } from '@/hooks/use-card-style';
import { labels, validate } from './fields';
import { useProfile } from './provider';
import { loadSuggestions, type DetectedSuggestion, type ProfilePatch } from './service';
import { ProfileHeading, ProfileStatus } from './ui';

export function DetectedReview() {
  const { session } = useSession();
  const { prefs } = usePreferences();
  const { profile, retry, save, saving } = useProfile();
  const card = useCardStyle();
  const userId = session?.user.id;
  const [suggestions, setSuggestions] = useState<DetectedSuggestion[]>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [decisions, setDecisions] = useState<Record<string, 'accepted' | 'rejected' | undefined>>({});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!userId || !prefs.suggestions) return;
    let active = true;
    void loadSuggestions(userId).then(
      (data) => { if (active) setSuggestions(data); },
      () => { if (active) setError('Couldn’t load detected information. Try again.'); },
    );
    return () => { active = false; };
  }, [userId, prefs.suggestions, attempt]);

  const accepted = (suggestions ?? []).filter((item) => decisions[item.id] === 'accepted');
  const patch: ProfilePatch = Object.fromEntries(accepted.map((item) => [item.field, item.value]));
  const invalid = accepted.some((item) => validate(item.field, item.value, true));
  async function submit() {
    if (saving || invalid || !accepted.length) return;
    setFailed(false);
    if (await save(patch)) {
      if (router.canGoBack()) router.back();
      else router.replace('/profile');
    } else setFailed(true);
  }
  return (
    <ModuleScreen footer={accepted.length > 0 ? <Button label={saving ? 'Saving…' : 'Save Accepted Changes'} disabled={saving || invalid || !profile.data} onPress={submit} /> : undefined}>
      <ProfileHeading detected />
      <ProfileStatus {...profile} retry={retry} />
      {!prefs.suggestions ? (
        <ThemedText themeColor="textSecondary">Detected information suggestions are disabled in Settings.</ThemedText>
      ) : (
        <>
          <ProfileStatus loading={!suggestions && !error} error={error} retry={() => { setError(undefined); setAttempt((value) => value + 1); }} />
          {suggestions?.length === 0 && (
            <View style={[card, { padding: 14, gap: 6 }]}>
              <ThemedText type="smallBold">No detected information to review</ThemedText>
              <ThemedText themeColor="textSecondary">Document suggestions will appear here when available.</ThemedText>
            </View>
          )}
          {profile.data && suggestions?.map((item) => {
            const decision = decisions[item.id];
            const issue = validate(item.field, item.value, true);
            return (
              <View key={item.id} style={[card, { padding: 14, gap: 9 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Glyph ios="sparkles" icon="auto_awesome" />
                  <ThemedText type="smallBold">{labels[item.field]}</ThemedText>
                </View>
                <ThemedText themeColor="textSecondary">Current · {profile.data![item.field] || 'Not provided'}</ThemedText>
                <ThemedText>Detected · {item.value}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">Source · {item.source}</ThemedText>
                {issue && <ThemedText themeColor="error" type="small">{issue} Edit this field manually.</ThemedText>}
                {decision ? (
                  <>
                    <ThemedText type="smallBold">{decision === 'accepted' ? 'Accepted for this save' : 'Suggestion rejected for this review'}</ThemedText>
                    <Button label="Undo" variant="outline" disabled={saving} onPress={() => setDecisions((prev) => ({ ...prev, [item.id]: undefined }))} />
                  </>
                ) : (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}><Button label="Reject" variant="outline" disabled={saving} onPress={() => setDecisions((prev) => ({ ...prev, [item.id]: 'rejected' }))} /></View>
                    <View style={{ flex: 1 }}><Button label="Accept" disabled={saving || !!issue} onPress={() => setDecisions((prev) => ({
                      ...prev,
                      ...Object.fromEntries((suggestions ?? []).filter((other) => other.field === item.field && prev[other.id] === 'accepted').map((other) => [other.id, undefined])),
                      [item.id]: 'accepted',
                    }))} /></View>
                  </View>
                )}
              </View>
            );
          })}
          {!!suggestions?.length && <ThemedText type="small" themeColor="textSecondary">Accepted values update your profile only after saving. Review decisions are for this visit.</ThemedText>}
        </>
      )}
      {failed && <ThemedText accessibilityRole="alert" themeColor="error">Couldn’t confirm your changes were saved. Check your connection and try again.</ThemedText>}
    </ModuleScreen>
  );
}
