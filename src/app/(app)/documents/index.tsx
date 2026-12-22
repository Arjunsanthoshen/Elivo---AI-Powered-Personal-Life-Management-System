import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { filterFiles, filters, sorts, type Filter, type Sort } from '@/components/documents/data';
import { DocumentScreen, DocumentStatus, FileRow, Icon, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function DocumentList() {
  const { files, loading, refreshing, error, refresh, cleanupPending, retryCleanup, busy, processing, checkProcessing } = useVault();
  const [search, setSearch] = useState('');
  const { category } = useLocalSearchParams<{ category?: string }>();
  const [filter, setFilter] = useState<Filter>(filters.includes(category as Filter) ? category as Filter : 'All');
  const [sort, setSort] = useState<Sort>('Newest first');
  const [sortOpen, setSortOpen] = useState(false);
  const theme = useTheme();
  const card = useCardStyle();
  const results = filterFiles(files, search, filter, sort);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  // Resolve the first visible set of completed/processing rows after a
  // restart. Bound concurrent requests so Vault browsing stays responsive.
  useFocusEffect(useCallback(() => {
    results.slice(0, 20)
      .filter(file => !processing[file.id] && (file.processing_status === 'completed' || file.processing_status === 'processing'))
      .slice(0, 4).forEach(file => checkProcessing(file.id));
  }, [checkProcessing, processing, results]));
  function upload() { Keyboard.dismiss(); setFilter('All'); setSearch(''); router.push('/documents/upload'); }
  return <DocumentScreen hero="vault" compactHero refreshing={refreshing} onRefresh={() => void refresh()} floatingAction={
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add Document"
      onPress={upload}
      style={({ pressed }) => [styles.center, { width: 56, height: 56, borderRadius: 28, backgroundColor: theme.button, opacity: pressed ? 0.75 : 1 }]}>
      <Icon name="plus" size={26} color="onButton" />
    </Pressable>
  }>
    <FormInput label="Search documents..." icon={require('@/assets/images/dashboard/search.png')} value={search} onChangeText={setSearch} returnKeyType="search" clearButtonMode="while-editing" />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
      {filters.map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: filter === value }} onPress={() => setFilter(value)} style={[styles.center, { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: theme.divider, backgroundColor: theme.card }, filter === value && { backgroundColor: theme.button, borderColor: theme.button }]}>
        <ThemedText style={Typography.caption} themeColor={filter === value ? 'onButton' : 'textSecondary'}>{value}</ThemedText>
      </Pressable>)}
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <ThemedText type="small" themeColor="textSecondary">{loading ? 'Loading documents…' : results.length === files.length ? `${files.length} ${files.length === 1 ? 'document' : 'documents'}` : `${results.length} of ${files.length} documents`}</ThemedText>
      <Pressable accessibilityRole="button" accessibilityLabel={`Sort by ${sort}`} accessibilityState={{ expanded: sortOpen }} onPress={() => setSortOpen(!sortOpen)} style={{ minHeight: 44, justifyContent: 'center' }}><ThemedText themeColor="accent" type="smallBold">{sort} ▾</ThemedText></Pressable>
    </View>
    {sortOpen && <View style={card}>{sorts.map(value => <Pressable key={value} accessibilityRole="button" onPress={() => { setSort(value); setSortOpen(false); }} style={styles.row}><ThemedText themeColor={sort === value ? 'accent' : 'text'}>{value}</ThemedText></Pressable>)}</View>}
    <DocumentStatus loading={loading} error={error} retry={() => void refresh()} />
    {cleanupPending && <View style={[card, { padding: 12, gap: 8 }]}><ThemedText themeColor="warning">Some file cleanup is pending. Retry when connected.</ThemedText><Button label="Retry Cleanup" disabled={busy} variant="outline" onPress={() => void retryCleanup()} /></View>}
    <View style={{ gap: Spacing.two }}>
      {results.map(file => <FileRow key={file.id} file={file} processingState={processing?.[file.id]} onPress={() => { Keyboard.dismiss(); router.push({ pathname: '/documents/viewer', params: { id: file.id } }); }} />)}
      {!loading && !error && !results.length && <View style={[card, { alignItems: 'center', padding: 24, gap: Spacing.two }]} accessibilityLiveRegion="polite">
        <Icon name="file" size={36} color="textSecondary" />
        <ThemedText style={Typography.heading}>{files.length ? 'No matching documents' : 'No documents yet'}</ThemedText>
        <ThemedText themeColor="textSecondary" style={[Typography.caption, { textAlign: 'center' }]}>{files.length ? 'Try another search or category.' : 'Add a PDF or image using the plus button.'}</ThemedText>
      </View>}
    </View>
  </DocumentScreen>;
}
