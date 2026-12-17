import { ModuleIcon } from '@/components/dashboard/cards';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog, Heading, Row } from '@/components/dashboard/controls';
import { usePreferences } from '@/components/dashboard/preferences';
import { ModuleScreen } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { modules } from '@/constants/dashboard';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function Modules() {
  const { prefs, save } = usePreferences();
  const [draft, setDraft] = useState(prefs.enabled);
  const [status, setStatus] = useState<'saving' | 'saved' | 'error'>();
  const theme = useTheme();
  const card = useCardStyle();
  async function submit() {
    setStatus('saving');
    setStatus((await save({ enabled: draft })) ? 'saved' : 'error');
  }
  function close() {
    setStatus(undefined);
    if (status === 'saved') router.dismissTo('/dashboard');
  }
  return (
    <ModuleScreen
      footer={<Button label="Save Preferences" disabled={status === 'saving'} onPress={submit} />}>
      <Heading
        art="modules"
        title="Choose Your Modules"
        description="Enable the features you want to use."
      />
      <View style={{ gap: 5 }}>
        {modules.map(({ label, icon, description }) => (
          <View style={card} key={label}>
            <Row
              title={label === 'Documents' ? 'Personal Documents' : label}
              detail={description}
              value={draft[label]}
              toggle={(value) => setDraft((prev) => ({ ...prev, [label]: value }))}
              leading={
                <View
                  style={{
                    width: 42,
                    height: 36,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: theme.tile,
                  }}>
                  <ModuleIcon icon={icon} size={26} />
                </View>
              }
            />
          </View>
        ))}
      </View>
      {(status === 'saved' || status === 'error') && (
        <Dialog
          title={status === 'saved' ? 'Preferences saved' : 'Couldn’t save preferences'}
          cancel={status === 'saved' ? 'View Dashboard' : 'Close'}
          close={close}>
          <ThemedText>
            {status === 'saved'
              ? 'Your Dashboard has been updated. Hidden modules keep their data.'
              : 'Changes apply for this session. Try saving again.'}
          </ThemedText>
        </Dialog>
      )}
    </ModuleScreen>
  );
}
