import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, View } from 'react-native';
import { SectionHeading } from '@/components/dashboard/cards';
import { Row } from '@/components/dashboard/controls';
import { usePreferences } from '@/components/dashboard/preferences';
import { useVault } from '@/components/documents/vault';
import { groupFor } from '@/components/documents/data';
import { ModuleScreen, styles, Icon } from '@/components/module-screen';
import { groups } from '@/components/profile/fields';
import { useProfile } from '@/components/profile/provider';
import { TrustedItems } from '@/components/profile/trusted-items';
import { FieldIcon, ProfileStatus } from '@/components/profile/ui';
import { ThemedText } from '@/components/themed-text';
import { avatars } from '@/constants/dashboard';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { formatDisplayDate } from '@/lib/date';

export default function Profile() {
  const { prefs } = usePreferences();
  const { profile, education, singletons, trustedLoading, trustedError, trustedItems, email, retry, reload } = useProfile();
  const { files, loading: documentsLoading, error: documentsError } = useVault();
  const hasPersonalDocuments = files.some(file => !file.family_profile_id && groupFor(file) === 'Personal');
  const theme = useTheme();
  const card = useCardStyle();
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const personal = profile.data;
  const personalSummary = personal
    ? [
        personal.name,
        formatDisplayDate(personal.birthDate, personal.birthDate),
        singletons.gender,
        singletons.blood_group,
        singletons.nationality,
        singletons.place_of_birth,
      ]
    : [];
  const identitySummary = groups.identity.map(field => singletons[field] ?? '');
  const categories = personal ? [
    ['personal', 'Personal Details', 'name', personalSummary],
    ['identity', 'Identity Documents', 'aadhaar_number', identitySummary],
    ['contact', 'Contact', 'phone', [email, ...groups.contact.map((field) => personal[field])]],
  ] as const : [];

  return (
    <ModuleScreen menu>
      <View style={[styles.row, { paddingHorizontal: 3 }]}>
        <Image source={avatars[prefs.avatar]} style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: theme.tile }} />
        <View style={{ flex: 1, gap: 3 }}>
          <ThemedText accessibilityRole="header" style={[Typography.wordmark, { fontSize: 24 }]}>
            {personal?.name || 'Personal Profile'}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">Your Elivo profile</ThemedText>
        </View>
        <Image source={require('@/assets/images/dashboard/leaves.png')} contentFit="contain"
          style={{ width: '21%', height: 90, marginRight: -18, alignSelf: 'flex-end' }} />
      </View>
      <ProfileStatus {...profile} retry={retry} />
      <ProfileStatus loading={trustedLoading && !trustedItems.length} error={trustedError} retry={retry} />
      <View style={{ gap: 7 }}>
        {categories.map(([group, title, field, values]) => (
          <View key={group} style={[card, { paddingVertical: 7 }]}>
            <Row leading={<FieldIcon field={field} size={30} />} title={title}
              detail={values.filter(Boolean).join(' • ') || 'Add your details'}
              onPress={() => router.push({ pathname: '/edit-information', params: { group } })} />
          </View>
        ))}
        <ProfileStatus {...education} retry={retry} />
        {education.data && (
          <View style={[card, { paddingVertical: 7 }]}>
            {education.data.map((entry) => (
              <Row key={entry.id} leading={<FieldIcon field="degree" size={30} />} title="Education"
                detail={[entry.value, entry.organization, entry.end_date ? formatDisplayDate(entry.end_date, entry.end_date) : ''].filter(Boolean).join(' • ')}
                onPress={() => router.push({ pathname: '/edit-information', params: { group: 'education', itemId: entry.id } })} />
            ))}
            <Row leading={<FieldIcon field="degree" size={30} />} title="Education"
              detail={education.data.length ? undefined : 'Add your education details'}
              onPress={() => router.push({ pathname: '/edit-information', params: { group: 'education' } })} />
          </View>
        )}
      </View>
      <TrustedItems />
      <Pressable accessibilityRole="button" onPress={() => router.push('/edit-information')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'center', minHeight: 40 }}>
        <Icon name="edit" color="accent" size={18} />
        <ThemedText themeColor="accent" style={Typography.link}>Review detected information</ThemedText>
      </Pressable>
      <View style={{ gap: 6 }}>
        <SectionHeading title="Source Documents" action="See All"
          onPress={() => router.push({ pathname: '/documents', params: { category: 'Personal' } })} />
        <View style={[card, { padding: 14 }]}>
          <ThemedText themeColor="textSecondary">{documentsLoading ? 'Loading your documents…' : documentsError ? 'Document sources are unavailable. Open the vault to retry.' : hasPersonalDocuments ? 'Review detected information to see available document sources.' : 'No personal documents yet.'}</ThemedText>
        </View>
      </View>
    </ModuleScreen>
  );
}
