import { router } from 'expo-router';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { emailError } from '@/auth/validation';
import { Button } from '@/components/button';
import { Dialog, Glyph, Heading, Row } from '@/components/dashboard/controls';
import { Logout } from '@/components/dashboard/logout';
import { usePreferences } from '@/components/dashboard/preferences';
import { FormInput } from '@/components/form-input';
import { ModuleScreen } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { avatars } from '@/constants/dashboard';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const actions = [
  ['Personal Info', 'Personal details, contact and education.', 'person', 'person'],
  ['Change Password', 'Set a new demo password.', 'lock', 'lock'],
  ['Connected Accounts', 'Manage sample connections.', 'link', 'link'],
  ['Data & Storage', 'Review your data and storage space.', 'externaldrive', 'database'],
  ['Logout', 'Sign out of your Elivo account.', 'rectangle.portrait.and.arrow.right', 'logout'],
] as const;
const usage = '4.2 GB of 15 GB used';
type Panel = (typeof actions)[number][0] | 'Choose Avatar';
export default function Account() {
  const [panel, setPanel] = useState<Panel>();
  const { prefs, save, error } = usePreferences();
  const card = useCardStyle();
  const theme = useTheme();
  const close = () => setPanel(undefined);
  return (
    <ModuleScreen>
      <Heading title="My Account" description="Manage your profile and account settings." />
      <View style={[card, { alignItems: 'center', padding: 12, gap: 5 }]}>
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 90,
            backgroundColor: theme.tile,
            borderRadius: 14,
            overflow: 'hidden',
          }}>
          {[false, true].map((right) => (
            <Image
              key={String(right)}
              source={require('@/assets/images/dashboard/leaves.png')}
              style={{
                position: 'absolute',
                bottom: -6,
                ...(right ? { right: 0 } : { left: 0 }),
                height: 90,
                width: 100,
                transform: [{ scaleX: right ? 1 : -1 }],
              }}
            />
          ))}
          <View
            style={{
              backgroundColor: theme.card,
              position: 'absolute',
              top: 62,
              left: -20,
              right: -20,
              height: 100,
              borderRadius: '50%',
            }}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose avatar"
          onPress={() => setPanel('Choose Avatar')}>
          <Image
            source={avatars[prefs.avatar]}
            style={{
              width: 90,
              height: 90,
              borderRadius: 45,
              backgroundColor: theme.summary,
              borderWidth: 3,
              borderColor: theme.card,
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 2,
              right: 0,
              padding: 5,
              borderRadius: 20,
              backgroundColor: theme.button,
              borderColor: theme.card,
              borderWidth: 2,
            }}>
            <Glyph ios="camera.fill" icon="photo_camera" size={17} color={theme.onButton} />
          </View>
        </Pressable>
        <ThemedText style={[Typography.heading, { textAlign: 'center' }]}>{prefs.name}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {prefs.email}
        </ThemedText>
        <Button
          label="Edit Profile"
          variant="outline"
          icon={require('@/assets/images/documents/edit.png')}
          tintIcon
          onPress={() => setPanel('Personal Info')}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => setPanel('Data & Storage')}
        style={[card, { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
        <Glyph ios="icloud" icon="cloud" size={36} color={theme.info} />
        <View style={{ flex: 1, gap: 4 }}>
          <ThemedText type="smallBold">Storage Usage</ThemedText>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <ThemedText themeColor="textSecondary" style={Typography.caption}>
              {usage}
            </ThemedText>
            <ThemedText type="smallBold">28%</ThemedText>
          </View>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: 28 }}
            style={{ height: 9, borderRadius: 6, backgroundColor: theme.divider }}>
            <View
              style={{ width: '28%', height: 9, borderRadius: 6, backgroundColor: theme.accent }}
            />
          </View>
        </View>
      </Pressable>
      <View style={{ gap: 6 }}>
        {actions.map(([title, detail, ios, icon]) => (
          <View key={title} style={card}>
            <Row
              title={title}
              detail={detail}
              danger={title === 'Logout'}
              leading={
                <Glyph
                  ios={ios}
                  icon={icon}
                  color={title === 'Logout' ? theme.error : theme.accent}
                />
              }
              onPress={() => title === 'Personal Info' ? router.push('/profile') : setPanel(title)}
            />
          </View>
        ))}
      </View>
      {panel === 'Logout' ? (
        <Logout close={close} />
      ) : (
        panel && (
          <Dialog title={panel} close={close}>
            {panel === 'Choose Avatar' && (
              <>
                <ThemedText>Choose a local picture for your demo profile.</ThemedText>
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}>
                  {avatars.map((source, avatar) => (
                    <Pressable
                      key={avatar}
                      accessibilityRole="button"
                      accessibilityLabel={['Portrait', 'Leaves', 'Elivo logo'][avatar]}
                      accessibilityState={{ selected: prefs.avatar === avatar }}
                      onPress={async () => {
                        if (await save({ avatar })) close();
                      }}>
                      <Image
                        source={source}
                        style={{
                          width: 66,
                          height: 66,
                          borderRadius: 33,
                          backgroundColor: theme.tile,
                          borderColor: prefs.avatar === avatar ? theme.accent : theme.divider,
                          borderWidth: 2,
                        }}
                      />
                    </Pressable>
                  ))}
                </View>
              </>
            )}
            {panel === 'Personal Info' && <Profile close={close} />}
            {panel === 'Change Password' && <Password />}
            {panel === 'Connected Accounts' && (
              <>
                <ThemedText>
                  Simulated connections only. No accounts are linked or accessed.
                </ThemedText>
                <Row title="Google" value={prefs.google} toggle={(google) => save({ google })} />
                <Row title="Apple" value={prefs.apple} toggle={(apple) => save({ apple })} />
              </>
            )}
            {panel === 'Data & Storage' && (
              <>
                <ThemedText type="smallBold">Sample storage • {usage}</ThemedText>
                <ThemedText>
                  Documents • 3 GB{'\n'}Images • 1 GB{'\n'}Other files • 0.2 GB
                </ThemedText>
                <ThemedText>
                  Uploads and reminders reset on logout or reload. Hiding a module keeps its data.
                </ThemedText>
                <ThemedText>
                  To remove saved preferences and profile details, clear Elivo’s local app data. No
                  files are stored in the cloud.
                </ThemedText>
              </>
            )}
            {error && (
              <ThemedText themeColor="error">Couldn’t save changes to this device.</ThemedText>
            )}
          </Dialog>
        )
      )}
    </ModuleScreen>
  );
}
function Profile({ close }: { close: () => void }) {
  const { prefs, save } = usePreferences();
  const [name, setName] = useState(prefs.name);
  const [email, setEmail] = useState(prefs.email);
  const [attempt, setAttempt] = useState(false);
  const issue = emailError(email);
  async function submit() {
    setAttempt(true);
    if (name.trim() && !issue && (await save({ name: name.trim(), email: email.trim() }))) close();
  }
  return (
    <>
      <ThemedText type="small">
        Use sample details. Editing your profile does not change demo login credentials.
      </ThemedText>
      <FormInput
        label="Full name"
        icon={require('@/assets/images/auth/name.png')}
        autoCapitalize="words"
        maxLength={60}
        value={name}
        onChangeText={setName}
        error={attempt && !name.trim() ? 'Enter your full name.' : undefined}
      />
      <FormInput
        label="Email"
        icon={require('@/assets/images/icons/email.png')}
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        error={attempt ? issue : undefined}
      />
      <Button label="Save Changes" onPress={submit} />
    </>
  );
}
function Password() {
  const [values, setValues] = useState(['', '', '']);
  const [status, setStatus] = useState('');
  const [current, next, confirm] = values;
  function submit() {
    if (current !== '123') return setStatus('Enter the current demo password (123).');
    if (next.trim().length < 8) return setStatus('Use at least 8 characters.');
    if (next !== confirm) return setStatus('Passwords do not match.');
    setValues(['', '', '']);
    setStatus('done');
  }
  if (status === 'done')
    return (
      <ThemedText>
        Simulation complete. No password was saved. Demo sign-in is unchanged.
      </ThemedText>
    );
  return (
    <>
      <ThemedText type="small">
        Use sample passwords only. Enter 123, then a new value with at least 8 characters.
      </ThemedText>
      {['Current password', 'New password', 'Confirm password'].map((label, index) => (
        <FormInput
          key={label}
          secureTextEntry
          autoComplete="off"
          label={label}
          icon={require('@/assets/images/icons/lock.png')}
          value={values[index]}
          onChangeText={(value) => {
            setStatus('');
            setValues(values.map((old, i) => (index === i ? value : old)));
          }}
        />
      ))}
      {!!status && (
        <ThemedText themeColor="error" accessibilityRole="alert">
          {status}
        </ThemedText>
      )}
      <Button label="Simulate Change" onPress={submit} />
    </>
  );
}
