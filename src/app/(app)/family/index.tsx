import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { DocumentStatus } from '@/components/documents/ui';
import { View } from 'react-native';

import { Button } from '@/components/button';
import { useFamily } from '@/components/family/store';
import { FamilyHero, FamilyScreen, MemberCard } from '@/components/family/ui';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function FamilyProfilesScreen() {
  const { members, successMessage, clearSuccess, storageError, remoteLoading, remoteError, refresh } = useFamily();
  const theme = useTheme();
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  return (
    <FamilyScreen>
      <FamilyHero title="Family Profiles" subtitle="Manage your family members and keep their key information in one place." />
      {!!successMessage && (
        <ThemedText accessibilityLiveRegion="polite" onPress={clearSuccess} style={{ color: theme.success, textAlign: 'center', fontWeight: '600' }}>
          {successMessage}
        </ThemedText>
      )}
      {storageError && <ThemedText accessibilityRole="alert" themeColor="warning" style={Typography.caption}>Couldn’t save family changes to this device. They’ll remain available for this session.</ThemedText>}
      <DocumentStatus loading={remoteLoading} error={remoteError} retry={() => void refresh()} />
      <View style={{ gap: 12 }}>
        {members.map((member) => (
          <MemberCard key={member.id} member={member} onPress={() => router.push({ pathname: '/family/[id]', params: { id: member.id } })} />
        ))}
        {!remoteLoading && !remoteError && !members.length && (
          <View style={{ alignItems: 'center', padding: 24, gap: 8 }}>
            <ThemedText accessibilityRole="header" style={Typography.heading}>Your family space is ready</ThemedText>
            <ThemedText themeColor="textSecondary" style={{ textAlign: 'center' }}>Add a family member to keep their details together.</ThemedText>
          </View>
        )}
      </View>
      <Button label="＋ Add Member" variant="outline" onPress={() => router.push('/family/add')} />
    </FamilyScreen>
  );
}
