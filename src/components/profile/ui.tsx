import { Image } from 'expo-image';
import { type ReactNode } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { styles } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useAppearance, useTheme } from '@/hooks/use-theme';
import { labels, type Field } from './fields';

const symbols = {
  name: ['person', 'person'],
  gender: ['person.2', 'person'],
  blood_group: ['drop', 'water_drop'],
  nationality: ['globe', 'public'],
  place_of_birth: ['mappin.and.ellipse', 'location_on'],
  aadhaar_number: ['person.text.rectangle', 'badge'],
  pan_number: ['creditcard', 'badge'],
  driving_licence_number: ['car', 'badge'],
  passport_number: ['doc.text', 'badge'],
  voter_id_number: ['person.text.rectangle', 'badge'],
  residence_permit_number: ['person.text.rectangle', 'badge'],
  city: ['mappin.and.ellipse', 'location_on'],
  degree: ['graduationcap', 'school'],
  phone: ['phone', 'call'],
  birthDate: ['calendar', 'calendar_month'],
  address: ['house', 'home'],
  email: ['envelope', 'mail'],
  institution: ['building.columns', 'account_balance'],
  graduationDate: ['calendar', 'calendar_month'],
  state: ['mappin.and.ellipse', 'location_on'],
  postalCode: ['mappin.and.ellipse', 'location_on'],
  country: ['mappin.and.ellipse', 'location_on'],
  file: ['doc.text', 'description'],
} as const;

export function FieldIcon({ field, size = 24 }: { field: Field | 'file'; size?: number }) {
  const [ios, icon] = symbols[field];
  return <Glyph ios={ios} icon={icon} size={size} />;
}
export function Badge({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <View
      style={{
        backgroundColor: theme.tile,
        borderRadius: 16,
        paddingHorizontal: 8,
        paddingVertical: 4,
      }}>
      <ThemedText themeColor="accent" style={[Typography.compact, { fontWeight: '700' }]}>
        {children}
      </ThemedText>
    </View>
  );
}

export function ProfileHeading({ autofill = false, detected = false }: { autofill?: boolean; detected?: boolean }) {
  const theme = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      <View style={[styles.center, { width: '100%', maxWidth: 280, height: 86 }]}>
        <View
          style={{
            position: 'absolute',
            bottom: 0,
            width: '100%',
            height: 49,
            borderRadius: 40,
            backgroundColor: theme.tile,
          }}
        />
        {['left', 'right'].map((side) => (
          <Image
            key={side}
            source={require('@/assets/images/dashboard/leaves.png')}
            contentFit="contain"
            style={{
              position: 'absolute',
              bottom: 0,
              [side]: 20,
              width: 80,
              height: 78,
              transform: [{ scaleX: side === 'left' ? 1 : -1 }],
            }}
          />
        ))}
        <View
          style={{
            width: 84,
            height: 76,
            borderRadius: 12,
            backgroundColor: theme.card,
            boxShadow: '0 3px 10px ' + theme.shadow,
            padding: 12,
            gap: 7,
          }}>
          {[54, 43, 52, 32].map((width, i) => (
            <View
              key={width}
              style={{
                width,
                height: i === 0 ? 10 : 5,
                borderRadius: 3,
                backgroundColor: theme.info,
                opacity: i === 0 ? 0.75 : 0.38,
              }}
            />
          ))}
          <View
            style={[
              styles.center,
              {
                position: 'absolute',
                bottom: 0,
                right: -15,
                width: 38,
                height: 38,
                borderRadius: 19,
                backgroundColor: theme.button,
              },
            ]}>
            <Glyph
              ios={autofill ? 'bolt.fill' : 'pencil'}
              icon={autofill ? 'bolt' : 'edit'}
              color={theme.onButton}
            />
          </View>
        </View>
      </View>
      <ThemedText
        accessibilityRole="header"
        style={[Typography.wordmark, { fontSize: 25, textAlign: 'center' }]}>
        {autofill ? 'Form Autofill' : detected ? 'Detected Information' : 'Edit Information'}
      </ThemedText>
      <ThemedText style={[Typography.caption, { textAlign: 'center' }]} themeColor="textSecondary">
        {autofill
          ? 'Choose which details Elivo may autofill in other apps.'
          : detected ? 'Review detected values before updating your profile.' : 'Update your personal information.'}
      </ThemedText>
    </View>
  );
}

export function FieldInput({
  field,
  value,
  change,
  error,
  children,
  editable = true,
}: {
  field: Field;
  value: string;
  change: (text: string) => void;
  error?: string;
  children?: ReactNode;
  editable?: boolean;
}) {
  const theme = useTheme();
  const { scheme } = useAppearance();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <FieldIcon field={field} size={21} />
        <ThemedText style={styles.label}>
          {labels[field]}
          {field === 'birthDate' || field === 'graduationDate' ? ' (DD-MM-YYYY)' : ''}
        </ThemedText>
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: 1,
          borderRadius: 9,
          backgroundColor: theme.input,
          borderColor: error ? theme.error : theme.inputBorder,
        }}>
        <TextInput
          accessibilityLabel={labels[field]}
          placeholder={
            field === 'birthDate' || field === 'graduationDate' ? 'DD-MM-YYYY'
              : field === 'blood_group' ? 'e.g. O+'
              : field === 'gender' ? 'Male, Female, or Other'
              : field === 'pan_number' ? 'e.g. ABCDE1234F'
              : undefined
          }
          placeholderTextColor={theme.placeholder}
          value={value}
          editable={editable}
          onChangeText={change}
          autoComplete="off"
          keyboardAppearance={scheme}
          selectionColor={theme.accent}
          autoCapitalize={field === 'email' ? 'none' : 'words'}
          keyboardType={
            field === 'email'
              ? 'email-address'
              : field === 'phone'
                ? 'phone-pad'
                : 'default'
          }
          maxLength={field === 'name' ? 60 : field === 'birthDate' || field === 'graduationDate' ? 10 : 254}
          style={[
            Typography.input,
            { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 12, color: theme.text },
          ]}
        />
        {children}
      </View>
      {!!error && (
        <ThemedText accessibilityRole="alert" themeColor="error" type="small">
          {error}
        </ThemedText>
      )}
    </View>
  );
}

export function ProfileStatus({ loading, error, retry }: { loading: boolean; error?: string; retry: () => void }) {
  const theme = useTheme();
  if (loading) return <ActivityIndicator color={theme.accent} accessibilityLabel="Loading profile" />;
  if (!error) return null;
  return (
    <View style={{ gap: 8 }}>
      <ThemedText accessibilityRole="alert" themeColor="error">{error}</ThemedText>
      <Button label="Retry" variant="outline" onPress={retry} />
    </View>
  );
}
