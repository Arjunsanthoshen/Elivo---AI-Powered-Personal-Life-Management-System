import { router } from 'expo-router';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { PasswordForm } from '@/auth/password-form';
import { Button } from '@/components/button';
import { Dialog, Glyph, Heading, Row } from '@/components/dashboard/controls';
import { Logout } from '@/components/dashboard/logout';
import { usePreferences } from '@/components/dashboard/preferences';
import { FormInput } from '@/components/form-input';
import { formatSize } from '@/components/documents/data';
import { useVault } from '@/components/documents/vault';
import { validate } from '@/components/profile/fields';
import { useProfile } from '@/components/profile/provider';
import { ProfileStatus } from '@/components/profile/ui';
import { ModuleScreen } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { ADMIN_AVATAR_CODE, ADMIN_AVATAR_INDEX, avatars } from '@/constants/dashboard';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const actions = [
  ['Personal Info', 'Personal details, contact and education.', 'person', 'person'],
  ['Change Password', 'Set a new account password.', 'lock', 'lock'],
  ['Connected Accounts', 'Manage sample connections.', 'link', 'link'],
  ['Data & Storage', 'Review your data and storage space.', 'externaldrive', 'database'],
  ['Logout', 'Sign out of your Elivo account.', 'rectangle.portrait.and.arrow.right', 'logout'],
] as const;
type Panel = (typeof actions)[number][0] | 'Choose Avatar';
export default function Account() {
  const [panel, setPanel] = useState<Panel>();
  const [adminPrompt, setAdminPrompt] = useState(false);
  const [adminCode, setAdminCode] = useState('');
  const [adminError, setAdminError] = useState<string>();
  const { prefs, save, error } = usePreferences();
  const { profile, email, retry } = useProfile();
  const { files, loading: vaultLoading, error: vaultError, refresh: refreshVault } = useVault();
  const size = files.reduce((sum, file) => sum + (file.file_size_bytes ?? 0), 0);
  const usage = vaultLoading ? 'Loading documents…' : vaultError ? 'Document storage unavailable' : `${formatSize(size)} · ${files.length} documents`;
  const card = useCardStyle();
  const theme = useTheme();
  const close = () => {
    setPanel(undefined);
    setAdminPrompt(false);
    setAdminCode('');
    setAdminError(undefined);
  };
  async function unlockAdminAvatar() {
    if (adminCode.trim() !== ADMIN_AVATAR_CODE) {
      setAdminError('Invalid code. Try again.');
      return;
    }
    if (await save({ avatar: ADMIN_AVATAR_INDEX })) close();
  }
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
        <ThemedText style={[Typography.heading, { textAlign: 'center' }]}>{profile.data?.name || 'My Account'}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {email}
        </ThemedText>
        <ProfileStatus {...profile} retry={retry} />
        <Button
          disabled={!profile.data}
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
          <ThemedText themeColor="textSecondary" style={Typography.caption}>{usage}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">Known document file sizes</ThemedText>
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
              adminPrompt ? (
                <>
                  <View style={{ alignItems: 'center', gap: 8 }}>
                    <Image
                      source={avatars[ADMIN_AVATAR_INDEX]}
                      style={{
                        width: 78,
                        height: 78,
                        borderRadius: 39,
                        borderWidth: 2,
                        borderColor: theme.accent,
                        backgroundColor: theme.tile,
                      }}
                    />
                    <ThemedText type="smallBold">Administrator Avatar</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
                      Enter the administrator code to unlock this avatar.
                    </ThemedText>
                  </View>
                  <FormInput
                    label="Administrator code"
                    icon={require('@/assets/images/icons/lock.png')}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    placeholder="Enter code"
                    value={adminCode}
                    onChangeText={(value) => {
                      setAdminCode(value);
                      if (adminError) setAdminError(undefined);
                    }}
                    onSubmitEditing={() => void unlockAdminAvatar()}
                    error={adminError}
                  />
                  <Button label="Unlock" onPress={() => void unlockAdminAvatar()} />
                  <Button
                    label="Back"
                    variant="outline"
                    onPress={() => {
                      setAdminPrompt(false);
                      setAdminCode('');
                      setAdminError(undefined);
                    }}
                  />
                </>
              ) : (
                <>
                  <ThemedText>Choose a local picture for your profile.</ThemedText>
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}>
                    {avatars.map((source, avatar) => {
                      const isAdmin = avatar === ADMIN_AVATAR_INDEX;
                      const selected = prefs.avatar === avatar;
                      return (
                        <Pressable
                          key={avatar}
                          accessibilityRole="button"
                          accessibilityLabel={['Portrait', 'Leaves', 'Elivo logo', 'Administrator'][avatar]}
                          accessibilityState={{ selected }}
                          onPress={async () => {
                            if (isAdmin && !selected) {
                              setAdminCode('');
                              setAdminError(undefined);
                              setAdminPrompt(true);
                              return;
                            }
                            if (await save({ avatar })) close();
                          }}
                          style={{ alignItems: 'center', gap: 4 }}>
                          <View>
                            <Image
                              source={source}
                              style={{
                                width: 66,
                                height: 66,
                                borderRadius: 33,
                                backgroundColor: theme.tile,
                                borderColor: selected ? theme.accent : theme.divider,
                                borderWidth: 2,
                              }}
                            />
                            {isAdmin && !selected && (
                              <View
                                style={{
                                  position: 'absolute',
                                  right: -2,
                                  bottom: -2,
                                  width: 22,
                                  height: 22,
                                  borderRadius: 11,
                                  backgroundColor: theme.card,
                                  borderWidth: 1,
                                  borderColor: theme.divider,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}>
                                <Glyph ios="lock.fill" icon="lock" size={12} color={theme.accent} />
                              </View>
                            )}
                          </View>
                          {isAdmin && (
                            <ThemedText style={Typography.compact} themeColor={selected ? 'accent' : 'textSecondary'}>
                              Admin
                            </ThemedText>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )
            )}
            {panel === 'Personal Info' && <Profile close={close} />}
            {panel === 'Change Password' && <PasswordForm />}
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
                <ThemedText type="smallBold">Document storage · {usage}</ThemedText>
                {!!vaultError && <Button label="Retry" variant="outline" onPress={() => void refreshVault()} />}
                {files.some(file => file.file_size_bytes == null) && <ThemedText themeColor="textSecondary" type="small">Some document file sizes are unavailable.</ThemedText>}
                <Button label="Open Document Vault" variant="outline" onPress={() => { close(); router.push('/documents'); }} />
                <ThemedText>Uploaded documents remain in your account when you sign out or reload. Session reminders reset.</ThemedText>
                <ThemedText>
                  Clearing Elivo’s local app data removes device preferences. Your personal profile is stored in your Supabase account.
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
  const { profile, email, save, saving, retry } = useProfile();
  const [draft, setDraft] = useState<string>();
  const [attempt, setAttempt] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = draft ?? profile.data?.name ?? '';
  const issue = validate('name', name, true);
  async function submit() {
    setAttempt(true);
    setFailed(false);
    if (saving || issue) return;
    if (await save({ name: name.trim() })) close();
    else setFailed(true);
  }
  if (!profile.data) return <ProfileStatus {...profile} retry={retry} />;
  return (
    <>
      <FormInput
        label="Full name"
        icon={require('@/assets/images/auth/name.png')}
        autoCapitalize="words"
        maxLength={60}
        value={name}
        editable={!saving}
        onChangeText={setDraft}
        error={attempt ? issue : undefined}
      />
      <FormInput
        label="Account email"
        icon={require('@/assets/images/icons/email.png')}
        value={email}
        editable={false}
      />
      <ThemedText type="small" themeColor="textSecondary">Email is managed by your sign-in account.</ThemedText>
      {failed && <ThemedText accessibilityRole="alert" themeColor="error">Couldn’t confirm your changes were saved. Check your connection and try again.</ThemedText>}
      <Button label={saving ? 'Saving…' : 'Save Changes'} disabled={saving} onPress={submit} />
    </>
  );
}
