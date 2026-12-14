import Constants from 'expo-constants';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog, Glyph, Heading, Row } from '@/components/dashboard/controls';
import { usePreferences } from '@/components/dashboard/preferences';
import { ModuleScreen } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { languages } from '@/constants/dashboard';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useAppearance } from '@/hooks/use-theme';

const groups = [
  [
    'App Preferences',
    [
      ['Notifications', 'Show the unread dot for demo alerts.', 'bell', 'notifications'],
      ['Privacy & Security', 'App lock, data protection, and more.', 'lock.shield', 'shield'],
      ['Theme', 'Light, Dark, or System default.', 'paintpalette', 'palette'],
      ['Language', '', 'globe', 'language'],
    ],
  ],
  [
    'Data & AI',
    [
      ['Backup & Sync', 'Keep your data safe and in sync.', 'icloud', 'cloud_sync'],
      ['AI Preferences', 'Personalize Elivo’s AI assistance.', 'sparkles', 'auto_awesome'],
    ],
  ],
  [
    'Support',
    [
      ['Help & Support', 'FAQs, guides, and contact details.', 'questionmark.circle', 'help'],
      ['About', 'App version, terms, and policies.', 'info.circle', 'info'],
    ],
  ],
] as const;
const themes = ['light', 'dark', 'system'] as const;
export default function SettingsScreen() {
  const { prefs, save, error } = usePreferences();
  const { preference, setPreference, storageError } = useAppearance();
  const [panel, setPanel] = useState<(typeof groups)[number][1][number][0]>();
  const card = useCardStyle();
  function option(label: string, selected: boolean, onPress: () => void) {
    return (
      <Pressable
        key={label}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        onPress={onPress}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
        <Glyph
          ios={selected ? 'checkmark.circle.fill' : 'circle'}
          icon={selected ? 'radio_button_checked' : 'radio_button_unchecked'}
        />
        <ThemedText>{label}</ThemedText>
      </Pressable>
    );
  }
  function toggle(
    field: 'lock' | 'protection' | 'backup' | 'wifi' | 'suggestions' | 'summaries',
    title: string,
  ) {
    return <Row title={title} value={prefs[field]} toggle={(value) => save({ [field]: value })} />;
  }
  return (
    <ModuleScreen>
      <Heading title="Settings" description="Customize your Elivo experience." art="settings" />
      {groups.map(([name, rows]) => (
        <View key={name} style={{ gap: 5 }}>
          <ThemedText
            themeColor="accent"
            style={[Typography.caption, { fontWeight: '700', marginLeft: 6 }]}>
            {name.toUpperCase()}
          </ThemedText>
          <View style={card}>
            {rows.map(([title, detail, ios, icon], index) => (
              <Row
                key={title}
                title={title}
                leading={<Glyph ios={ios} icon={icon} />}
                divider={index > 0}
                detail={title === 'Language' ? prefs.language : detail}
                {...(title === 'Notifications'
                  ? {
                      value: prefs.notifications,
                      toggle: (notifications: boolean) => save({ notifications }),
                    }
                  : { onPress: () => setPanel(title) })}
              />
            ))}
          </View>
        </View>
      ))}
      {panel && (
        <Dialog title={panel} close={() => setPanel(undefined)}>
          {panel === 'Theme' && (
            <>
              <ThemedText>System follows your device appearance.</ThemedText>
              {themes.map((value) =>
                option(value[0].toUpperCase() + value.slice(1), value === preference, () =>
                  setPreference(value),
                ),
              )}
              {storageError && (
                <ThemedText themeColor="error">
                  Couldn’t save the theme. Select it again to retry.
                </ThemedText>
              )}
            </>
          )}
          {panel === 'Language' && (
            <>
              <ThemedText>Only your preference is saved. Translation is coming soon.</ThemedText>
              {languages.map((language) =>
                option(language, language === prefs.language, () => save({ language })),
              )}
            </>
          )}
          {panel === 'Privacy & Security' && (
            <>
              <ThemedText>
                Simulation only. These switches do not lock the app or protect stored data.
              </ThemedText>
              {toggle('lock', 'App lock')}
              {toggle('protection', 'Hide sensitive previews')}
            </>
          )}
          {panel === 'Backup & Sync' && (
            <>
              <ThemedText>Simulated backup • No data leaves this device.</ThemedText>
              {toggle('backup', 'Automatic backup')}
              {toggle('wifi', 'Wi-Fi only')}
              <ThemedText type="small">Last demo backup • {prefs.lastBackup || 'Never'}</ThemedText>
              <Button
                label="Simulate backup"
                onPress={() => save({ lastBackup: new Date().toLocaleString() })}
              />
            </>
          )}
          {panel === 'AI Preferences' && (
            <>
              <ThemedText>
                Demo preferences only. No AI service processes your information.
              </ThemedText>
              {toggle('suggestions', 'Smart suggestions')}
              {toggle('summaries', 'Document summaries')}
            </>
          )}
          {panel === 'Help & Support' && (
            <>
              <ThemedText type="smallBold">How do I restore a hidden module?</ThemedText>
              <ThemedText>
                Open Menu → Choose Your Modules, enable it and save your preferences.
              </ThemedText>
              <ThemedText type="smallBold">How do I add a reminder?</ThemedText>
              <ThemedText>
                Open Reminders, tap Add Reminder, then enter a title and date and save.
              </ThemedText>
              <ThemedText type="smallBold">Support</ThemedText>
              <ThemedText>
                Sample contact • support@example.com. Live support is unavailable in this demo.
              </ThemedText>
            </>
          )}
          {panel === 'About' && (
            <>
              <ThemedText type="smallBold">
                Elivo • Version {Constants.expoConfig?.version}
              </ThemedText>
              <ThemedText>
                Organize your documents, reminders and everyday tasks in one place.
              </ThemedText>
              <ThemedText type="smallBold">Demo terms</ThemedText>
              <ThemedText>
                Use sample data only. This preview does not deliver reminders or back up files.
              </ThemedText>
              <ThemedText type="smallBold">Privacy policy</ThemedText>
              <ThemedText>
                Profile and preferences stay on this device after logout. Clear app data to remove
                them.
              </ThemedText>
            </>
          )}
          {error && (
            <ThemedText themeColor="error">Couldn’t save changes to this device.</ThemedText>
          )}
        </Dialog>
      )}
    </ModuleScreen>
  );
}
