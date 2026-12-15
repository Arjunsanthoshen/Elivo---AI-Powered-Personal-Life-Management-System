import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { SectionHeading } from '@/components/dashboard/cards';
import { Row } from '@/components/dashboard/controls';
import { usePreferences } from '@/components/dashboard/preferences';
import { degree, identity } from '@/components/documents/data';
import { ModuleScreen, styles, Icon } from '@/components/module-screen';
import { Badge, FieldIcon } from '@/components/profile/ui';
import { openFile } from '@/components/reminders/ui';
import { ThemedText } from '@/components/themed-text';
import { avatars } from '@/constants/dashboard';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const sources = [
  [identity, 'file', 'Used for name & date of birth'],
  [degree, 'degree', 'Used for education details'],
] as const;
export default function Profile() {
  const { prefs } = usePreferences();
  const theme = useTheme();
  const card = useCardStyle();
  const categories = [
    ['personal', 'Personal Details', 'name', [prefs.name, prefs.birthDate, prefs.gender]],
    ['contact', 'Contact', 'phone', [prefs.email, prefs.phone, prefs.address, prefs.city]],
    ['education', 'Education', 'degree', [prefs.degree, prefs.institution, prefs.year]],
  ] as const;
  return (
    <ModuleScreen menu>
      <View style={[styles.row, { paddingHorizontal: 3 }]}>
        <Image
          source={avatars[prefs.avatar]}
          style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: theme.tile }}
        />
        <View style={{ flex: 1, gap: 3 }}>
          <ThemedText accessibilityRole="header" style={[Typography.wordmark, { fontSize: 24 }]}>
            {prefs.name}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Your Elivo profile
          </ThemedText>
        </View>
        <Image
          source={require('@/assets/images/dashboard/leaves.png')}
          contentFit="contain"
          style={{ width: '21%', height: 90, marginRight: -18, alignSelf: 'flex-end' }}
        />
      </View>
      <View style={{ gap: 7 }}>
        {categories.map(([group, title, field, values]) => (
          <View key={group} style={[card, { paddingVertical: 7 }]}>
            <Row
              leading={<FieldIcon field={field} size={30} />}
              title={title}
              detail={values.join(' • ')}
              onPress={() => router.push({ pathname: '/edit-information', params: { group } })}
            />
          </View>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/edit-information')}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 7,
          alignSelf: 'center',
          minHeight: 40,
        }}>
        <Icon name="edit" color="accent" size={18} />
        <ThemedText themeColor="accent" style={Typography.link}>
          Edit city & education
        </ThemedText>
      </Pressable>
      <View style={{ gap: 6 }}>
        <SectionHeading
          title="Source Documents"
          action="See All"
          onPress={() => router.push({ pathname: '/documents', params: { category: 'Personal' } })}
        />
        {sources.map(([file, field, detail]) => (
          <Pressable
            key={file.id}
            accessibilityRole="button"
            accessibilityLabel={file.name}
            style={[card, styles.row, { minHeight: 68 }]}
            onPress={() => openFile(file.id)}>
            <FieldIcon field={field} size={28} />
            <View style={{ flex: 1 }}>
              <ThemedText type="smallBold">{file.name}</ThemedText>
              <ThemedText style={Typography.compact} themeColor="textSecondary">
                {detail}
              </ThemedText>
            </View>
            <Badge>Linked</Badge>
          </Pressable>
        ))}
      </View>
    </ModuleScreen>
  );
}
