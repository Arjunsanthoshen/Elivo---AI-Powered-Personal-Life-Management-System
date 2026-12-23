import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { categoryCounts, filterFiles, filters, primaryFilters, sorts, type Filter, type Sort } from '@/components/documents/data';
import { CategoryFilterSheet } from '@/components/documents/filter-sheet';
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
  const [filterOpen, setFilterOpen] = useState(false);
  const [sort, setSort] = useState<Sort>('Newest first');
  const [sortOpen, setSortOpen] = useState(false);
  const theme = useTheme();
  const card = useCardStyle();
  const results = filterFiles(files, search, filter, sort);
  const counts = categoryCounts(files);
  const secondarySelected = !(primaryFilters as readonly string[]).includes(filter);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  // Resolve the first visible set of uploaded/completed/processing rows after a
  // restart. Bound concurrent requests so Vault browsing stays responsive.
  useFocusEffect(useCallback(() => {
    results.slice(0, 20)
      .filter(file => !processing[file.id] && (file.processing_status === 'completed' || file.processing_status === 'processing' || file.processing_status === 'uploaded'))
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
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minWidth: 0 }}>
        {primaryFilters.map(value => {
          const selected = filter === value;
          return <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${value}, ${counts[value]} documents`}
            onPress={() => setFilter(value)}
            style={[
              styles.center,
              { flexShrink: 1, minHeight: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 1, borderColor: theme.divider, backgroundColor: theme.card },
              selected && { backgroundColor: theme.button, borderColor: theme.button },
            ]}>
            <ThemedText numberOfLines={1} style={Typography.caption} themeColor={selected ? 'onButton' : 'textSecondary'}>
              {value} ({counts[value]})
            </ThemedText>
          </Pressable>;
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={secondarySelected ? `More categories, ${filter} selected` : 'More categories'}
        accessibilityState={{ expanded: filterOpen, selected: secondarySelected }}
        onPress={() => { Keyboard.dismiss(); setFilterOpen(true); }}
        style={[
          styles.center,
          { width: 40, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.divider, backgroundColor: theme.card },
          secondarySelected && { backgroundColor: theme.button, borderColor: theme.button },
        ]}>
        <Glyph ios="line.3.horizontal.decrease" icon="filter_list" size={20} color={secondarySelected ? theme.onButton : theme.icon} />
      </Pressable>
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 }}>
        <ThemedText type="small" themeColor="textSecondary">
          {loading ? 'Loading documents…' : results.length === files.length ? `${files.length} ${files.length === 1 ? 'document' : 'documents'}` : `${results.length} of ${files.length} documents`}
        </ThemedText>
        {secondarySelected && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Clear ${filter} filter`}
            onPress={() => setFilter('All')}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 14,
              backgroundColor: theme.tile,
              borderWidth: 1,
              borderColor: theme.accent,
            }}>
            <ThemedText style={[Typography.compact, { fontWeight: '700' }]} themeColor="accent">
              {filter} ({counts[filter]})
            </ThemedText>
            <Glyph ios="xmark" icon="close" size={12} color={theme.accent} />
          </Pressable>
        )}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Sort by ${sort}`} accessibilityState={{ expanded: sortOpen }} onPress={() => setSortOpen(!sortOpen)} style={{ minHeight: 40, justifyContent: 'center' }}><ThemedText themeColor="accent" type="smallBold">{sort} ▾</ThemedText></Pressable>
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
    <CategoryFilterSheet
      visible={filterOpen}
      selected={filter}
      counts={counts}
      onSelect={setFilter}
      onClose={() => setFilterOpen(false)}
    />
  </DocumentScreen>;
}
