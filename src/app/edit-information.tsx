import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog, Glyph, Row } from '@/components/dashboard/controls';
import { usePreferences } from '@/components/dashboard/preferences';
import { ModuleScreen, styles } from '@/components/module-screen';
import { groups, labels, suggestions, validate, type Field } from '@/components/profile/fields';
import { FieldInput, ProfileHeading } from '@/components/profile/ui';
import { openFile } from '@/components/reminders/ui';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function EditInformation() {
  const { group } = useLocalSearchParams<{ group?: string }>();
  const fields: readonly Field[] =
    group === 'contact' || group === 'personal' || group === 'education'
      ? groups[group]
      : groups.detected;
  const { prefs, save } = usePreferences();
  const card = useCardStyle();
  const [draft, setDraft] = useState<Partial<Record<Field, string>>>({});
  const [attempt, setAttempt] = useState(false);
  const [status, setStatus] = useState<'saving' | 'saved' | 'error'>();
  const value = (key: Field) => draft[key] ?? prefs[key];
  async function submit() {
    Keyboard.dismiss();
    setAttempt(true);
    if (fields.some((key) => validate(key, value(key)))) return;
    setStatus('saving');
    const patch = Object.fromEntries(fields.map((key) => [key, value(key).trim()]));
    setStatus((await save(patch)) ? 'saved' : 'error');
  }
  return (
    <ModuleScreen
      footer={<Button label="Save Changes" disabled={status === 'saving'} onPress={submit} />}>
      <ProfileHeading />
      {fields.map((field) => (
        <View key={field} style={[card, { padding: 12, gap: 8 }]}>
          <Editor
            field={field}
            value={value(field)}
            error={attempt ? validate(field, value(field)) : undefined}
            update={(text) => setDraft((prev) => ({ ...prev, [field]: text }))}
          />
        </View>
      ))}
      {attempt && fields.some((key) => validate(key, value(key))) && (
        <ThemedText themeColor="error" accessibilityRole="alert">
          Check the highlighted fields before saving.
        </ThemedText>
      )}
      {status === 'error' && (
        <ThemedText themeColor="error">
          Changes apply only this session. Try saving again.
        </ThemedText>
      )}
      {status === 'saved' && (
        <Dialog
          title="Profile saved"
          cancel="Done"
          close={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}>
          <ThemedText>Your Elivo profile is up to date.</ThemedText>
        </Dialog>
      )}
    </ModuleScreen>
  );
}

function Editor({
  field,
  value,
  error,
  update,
}: {
  field: Field;
  value: string;
  error?: string;
  update: (s: string) => void;
}) {
  const { prefs } = usePreferences();
  const theme = useTheme();
  const suggestion = field === 'city' || field === 'degree' ? suggestions[field] : undefined;
  const [expanded, setExpanded] = useState(false);
  const [decision, setDecision] = useState<'rejected' | 'accepted'>();
  const [previous, setPrevious] = useState('');
  function manual(text: string) {
    if (decision === 'accepted') setDecision(undefined);
    update(text);
  }
  return (
    <>
      <FieldInput field={field} value={value} change={manual} error={error}>
        {suggestion && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={'Choose ' + labels[field]}
            aria-expanded={expanded}
            style={[styles.center, { width: 44, height: 44 }]}
            onPress={() => {
              Keyboard.dismiss();
              setExpanded(!expanded);
            }}>
            <Glyph
              ios={expanded ? 'chevron.up' : 'chevron.down'}
              icon={expanded ? 'expand_less' : 'expand_more'}
              color={theme.icon}
              size={20}
            />
          </Pressable>
        )}
      </FieldInput>
      {expanded &&
        suggestion?.choices.map((choice) => (
          <Row
            key={choice}
            title={choice}
            divider
            onPress={() => {
              manual(choice);
              setExpanded(false);
            }}
          />
        ))}
      {suggestion && prefs.suggestions && (
        <View
          style={{
            paddingHorizontal: 10,
            paddingTop: 8,
            borderRadius: 10,
            backgroundColor: theme.tile,
          }}>
          {decision !== 'rejected' && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Glyph ios="sparkles" icon="auto_awesome" size={20} />
              <View style={{ flex: 1 }}>
                <ThemedText style={Typography.caption}>
                  Detected <ThemedText type="smallBold">{suggestion.value}</ThemedText>
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={5}
                  onPress={() => openFile(suggestion.source.id)}>
                  <ThemedText
                    themeColor="accent"
                    style={[Typography.caption, { textDecorationLine: 'underline' }]}>
                    Source · {suggestion.source.name}
                  </ThemedText>
                </Pressable>
              </View>
              {decision === 'accepted' && <Glyph ios="checkmark.circle.fill" icon="check_circle" />}
            </View>
          )}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              minHeight: 40,
              justifyContent: 'flex-end',
            }}>
            {decision ? (
              <>
                <ThemedText style={[Typography.caption, { flex: 1 }]}>
                  {decision === 'accepted' ? 'Accepted' : 'Suggestion rejected'}
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() => {
                    if (decision === 'accepted') update(previous);
                    setDecision(undefined);
                  }}>
                  <ThemedText type="smallBold" themeColor="accent">
                    Undo
                  </ThemedText>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'Reject ' + labels[field]}
                  hitSlop={6}
                  onPress={() => setDecision('rejected')}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Reject
                  </ThemedText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'Accept ' + labels[field]}
                  hitSlop={6}
                  onPress={() => {
                    setPrevious(value);
                    update(suggestion.value);
                    setDecision('accepted');
                    setExpanded(false);
                  }}>
                  <ThemedText type="smallBold" themeColor="accent">
                    ✓ Accept
                  </ThemedText>
                </Pressable>
              </>
            )}
          </View>
        </View>
      )}
    </>
  );
}
