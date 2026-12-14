import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { filters, groups, type Filter } from '@/components/documents/data';
import { DocumentScreen, FileRow, icons, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function DocumentList() {
  const { files } = useVault();
  const [search, setSearch] = useState('');
  const { category } = useLocalSearchParams<{ category?: string }>();
  const [filter, setFilter] = useState<Filter>(category === 'Personal' ? 'Personal' : 'All');
  const theme = useTheme();
  const card = useCardStyle();
  const query = search.trim().toLowerCase();
  const results = files.filter(
    ({ name, category }) =>
      (filter === 'All' || groups[category] === filter) &&
      [name, category, groups[category]].some((value) => value.toLowerCase().includes(query)),
  );
  function upload() {
    Keyboard.dismiss();
    setFilter('All');
    setSearch('');
    router.push('/documents/upload');
  }
  return (
    <DocumentScreen
      hero="vault"
      footer={<Button label="Add Document" icon={icons.plus} tintIcon onPress={upload} />}>
      <FormInput
        label="Search documents..."
        icon={require('@/assets/images/dashboard/search.png')}
        value={search}
        onChangeText={setSearch}
        returnKeyType="search"
        clearButtonMode="while-editing"
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {filters.map((value) => {
          const active = filter === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(value)}
              style={[
                card,
                styles.center,
                { flexGrow: 1, minHeight: 36, paddingHorizontal: Spacing.two, borderRadius: 22 },
                active && { backgroundColor: theme.button, borderColor: theme.button },
              ]}>
              <ThemedText style={Typography.caption} themeColor={active ? 'onButton' : 'textSecondary'}>
                {value}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      <View style={{ gap: Spacing.two }}>
        {results.map((file) => (
          <FileRow
            key={file.id}
            file={file}
            onPress={() => {
              Keyboard.dismiss();
              router.push({ pathname: '/documents/viewer', params: { id: file.id } });
            }}
          />
        ))}
        {!results.length && (
          <ThemedText accessibilityLiveRegion="polite" themeColor="textSecondary">
            No matching documents.
          </ThemedText>
        )}
      </View>
    </DocumentScreen>
  );
}
