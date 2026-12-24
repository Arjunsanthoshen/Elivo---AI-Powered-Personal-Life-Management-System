import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { EmptyState } from '@/components/empty-state';
import { categoryCounts, filterFiles, filters, groupFor, primaryFilters, sorts, type Filter, type Sort, type VaultFile } from '@/components/documents/data';
import { shareDocumentFiles } from '@/components/documents/device-files';
import { CategoryFilterSheet } from '@/components/documents/filter-sheet';
import { searchDocuments, vaultRowStatus } from '@/components/documents/processing';
import { signedDocumentUrl } from '@/components/documents/service';
import { DocumentScreen, DocumentStatus, FileRow, Icon, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const SEARCH_DEBOUNCE_MS = 250;
const EMPTY_MATCHES = new Map<string, string[]>();

export default function DocumentList() {
  const userId = useSession().session?.user.id ?? '';
  const {
    files, loading, refreshing, error, refresh, cleanupPending, retryCleanup, busy, remove,
    processing, checkProcessing, batch, retryBatchItem, dismissBatch, dismissDuplicate,
  } = useVault();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const { category } = useLocalSearchParams<{ category?: string }>();
  const [filter, setFilter] = useState<Filter>(filters.includes(category as Filter) ? category as Filter : 'All');
  const [remoteState, setRemoteState] = useState<{ key: string; matches: Map<string, string[]> }>({ key: '', matches: EMPTY_MATCHES });
  const [filterOpen, setFilterOpen] = useState(false);
  const [sort, setSort] = useState<Sort>('Newest first');
  const [sortOpen, setSortOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkConfirmDelete, setBulkConfirmDelete] = useState(false);
  const [bulkAction, setBulkAction] = useState<'share' | 'delete'>();
  const [bulkProgress, setBulkProgress] = useState<string>();
  const [bulkNotice, setBulkNotice] = useState<{ tone: 'success' | 'warning' | 'error'; text: string }>();
  const bulkLock = useRef(false);
  const theme = useTheme();
  const card = useCardStyle();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const searchKey = debouncedSearch.length >= 2 ? `${userId}::${filter}::${debouncedSearch}` : '';
  useEffect(() => {
    if (!userId || !searchKey) return;
    const controller = new AbortController();
    void searchDocuments(userId, debouncedSearch, controller.signal, { category: filter })
      .then(matches => {
        if (!controller.signal.aborted) {
          setRemoteState({ key: searchKey, matches: new Map(matches.map(item => [item.document_id, item.matched_fields])) });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setRemoteState({ key: searchKey, matches: EMPTY_MATCHES });
      });
    return () => controller.abort();
  }, [debouncedSearch, filter, searchKey, userId]);

  const remoteMatches = searchKey && remoteState.key === searchKey ? remoteState.matches : EMPTY_MATCHES;
  const searching = Boolean(userId && searchKey && remoteState.key !== searchKey);

  const results = useMemo(() => {
    const localResults = filterFiles(files, search, filter, sort);
    const localIds = new Set(localResults.map(file => file.id));
    const extraMatches = debouncedSearch.length >= 2
      ? files.filter(file => !localIds.has(file.id) && remoteMatches.has(file.id) && (filter === 'All' || groupFor(file) === filter))
      : [];
    return [...localResults, ...extraMatches];
  }, [debouncedSearch, files, filter, remoteMatches, search, sort]);
  const counts = categoryCounts(files);
  const secondarySelected = !(primaryFilters as readonly string[]).includes(filter);
  const availableIds = useMemo(() => new Set(files.map(file => file.id)), [files]);
  const selectedFiles = useMemo(
    () => files.filter(file => selectedIds.has(file.id) && file.owner_user_id === userId),
    [files, selectedIds, userId],
  );
  const allVisibleSelected = results.length > 0 && results.every(file => selectedIds.has(file.id));
  const selectionDisabled = !!bulkAction || busy;

  function enterSelection(file: VaultFile) {
    if (bulkLock.current) return;
    Keyboard.dismiss();
    setBulkNotice(undefined);
    setSelectionMode(true);
    setSelectedIds(new Set([file.id]));
  }

  function toggleSelected(file: VaultFile) {
    if (bulkLock.current) return;
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (next.has(file.id)) next.delete(file.id);
      else next.add(file.id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (bulkLock.current) return;
    if (allVisibleSelected) {
      setSelectedIds(previous => {
        const next = new Set(previous);
        for (const file of results) next.delete(file.id);
        return next;
      });
    } else {
      setSelectedIds(previous => {
        const next = new Set(previous);
        for (const file of results) {
          if (availableIds.has(file.id)) next.add(file.id);
        }
        return next;
      });
    }
  }

  function cancelSelection() {
    if (bulkLock.current) return;
    setSelectionMode(false);
    setSelectedIds(new Set());
    setBulkConfirmDelete(false);
    setBulkProgress(undefined);
  }

  async function handleBulkShare() {
    if (bulkLock.current || !selectedFiles.length || !userId) return;
    const targets = [...selectedFiles];
    bulkLock.current = true;
    setBulkAction('share');
    setBulkNotice(undefined);
    setBulkProgress(targets.length > 1 ? `Preparing 1 of ${targets.length}…` : 'Preparing document…');
    try {
      const shareResult = await shareDocumentFiles(
        targets.map(file => ({
          file,
          getUrl: () => signedDocumentUrl(userId, file.id),
        })),
        (index, total) => setBulkProgress(total > 1 ? `Sharing ${index} of ${total}…` : 'Sharing document…'),
      );
      if (shareResult.unsupported) {
        setBulkNotice({
          tone: 'warning',
          text: Platform.OS === 'web'
            ? 'Sharing multiple files at once isn’t supported by this browser. Share documents individually.'
            : 'Sharing is unavailable on this device.',
        });
      } else if (shareResult.failed.length && shareResult.shared.length) {
        setBulkNotice({
          tone: 'warning',
          text: `Shared ${shareResult.shared.length} ${shareResult.shared.length === 1 ? 'document' : 'documents'}. ${shareResult.failed.length} could not be shared.`,
        });
      } else if (shareResult.failed.length) {
        setBulkNotice({
          tone: 'error',
          text: `Couldn’t share the selected ${shareResult.failed.length === 1 ? 'document' : 'documents'}. Check your connection and try again.`,
        });
      } else {
        setBulkNotice({
          tone: 'success',
          text: `Shared ${shareResult.shared.length} ${shareResult.shared.length === 1 ? 'document' : 'documents'}.`,
        });
        setSelectionMode(false);
        setSelectedIds(new Set());
      }
    } catch {
      setBulkNotice({ tone: 'error', text: 'Couldn’t share the selected documents. Try again.' });
    } finally {
      bulkLock.current = false;
      setBulkAction(undefined);
      setBulkProgress(undefined);
    }
  }

  async function confirmBulkDelete() {
    if (bulkLock.current || !selectedFiles.length) return;
    const targets = [...selectedFiles];
    bulkLock.current = true;
    setBulkAction('delete');
    setBulkNotice(undefined);
    const deleted: string[] = [];
    const failedIds = new Set<string>();
    let processingSkipped = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const file = targets[i];
        setBulkProgress(`Deleting ${i + 1} of ${targets.length}…`);
        if (file.processing_status === 'processing' || processing[file.id]?.running) {
          failedIds.add(file.id);
          processingSkipped++;
          continue;
        }
        try {
          await remove(file);
          deleted.push(file.id);
        } catch {
          failedIds.add(file.id);
        }
      }
      setBulkConfirmDelete(false);
      if (failedIds.size) {
        setSelectedIds(failedIds);
        const detail = processingSkipped ? ` (${processingSkipped} still processing)` : '';
        setBulkNotice({
          tone: deleted.length ? 'warning' : 'error',
          text: deleted.length
            ? `Deleted ${deleted.length} ${deleted.length === 1 ? 'document' : 'documents'}. ${failedIds.size} could not be deleted${detail}.`
            : `Couldn’t delete ${failedIds.size === 1 ? 'the selected document' : `${failedIds.size} documents`}${detail}.`,
        });
      } else {
        setSelectionMode(false);
        setSelectedIds(new Set());
        setBulkNotice({
          tone: 'success',
          text: `Deleted ${deleted.length} ${deleted.length === 1 ? 'document' : 'documents'}. Accepted profile information was preserved.`,
        });
      }
    } finally {
      bulkLock.current = false;
      setBulkAction(undefined);
      setBulkProgress(undefined);
    }
  }

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  // Resolve visible unprocessed/processing/completed rows when returning to the
  // Vault so status badges (Needs review, Queued, Failed) stay accurate without
  // creating duplicate jobs.
  useFocusEffect(useCallback(() => {
    results
      .filter(file => (!processing[file.id] || (processing[file.id]?.stage === 'completed' && !processing[file.id]?.error && !processing[file.id]?.queued && !processing[file.id]?.running &&
        Date.now() - (processing[file.id]?.checkedAt ?? 0) > 300_000)) && (file.processing_status === 'completed' || file.processing_status === 'processing' || file.processing_status === 'uploaded'))
      .slice(0, 4).forEach(file => checkProcessing(file.id));
  }, [checkProcessing, processing, results]));

  const activeBatchCount = batch.filter(item => item.status === 'pending' || item.status === 'uploading').length;
  const failedBatchCount = batch.filter(item => item.status === 'error').length;
  const completedBatchCount = batch.filter(item => (item.status === 'uploaded' || item.status === 'duplicate')).length;
  const showBatchCard = activeBatchCount > 0 || failedBatchCount > 0;
  const visibleBatch = activeBatchCount > 0 ? batch : batch.filter(item => item.status === 'error');
  const duplicateNotices = activeBatchCount === 0 ? batch.filter(item => item.status === 'duplicate') : [];

  function matchHintFor(fileId: string) {
    if (debouncedSearch.length < 2) return undefined;
    const matched = remoteMatches.get(fileId)?.filter(label => label !== 'title' && label !== 'category');
    return matched?.length ? matched[0] : undefined;
  }

  function upload() { Keyboard.dismiss(); setFilter('All'); setSearch(''); router.push('/documents/upload'); }
  return <DocumentScreen hero="vault" compactHero refreshing={refreshing} onRefresh={() => void refresh()} floatingAction={selectionMode ? undefined : (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add Document"
      onPress={upload}
      style={({ pressed }) => [styles.center, { width: 56, height: 56, borderRadius: 28, backgroundColor: theme.button, opacity: pressed ? 0.75 : 1 }]}>
      <Icon name="plus" size={26} color="onButton" />
    </Pressable>
  )} footer={selectionMode ? (
    <View style={{ gap: 6 }}>
      {bulkProgress && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <ActivityIndicator size="small" color={theme.accent} />
          <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">{bulkProgress}</ThemedText>
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button
            label={bulkAction === 'share' ? 'Sharing…' : 'Share'}
            variant="outline"
            disabled={selectionDisabled || !selectedFiles.length}
            onPress={() => void handleBulkShare()}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete ${selectedFiles.length} selected ${selectedFiles.length === 1 ? 'document' : 'documents'}`}
            accessibilityState={{ disabled: selectionDisabled || !selectedFiles.length }}
            disabled={selectionDisabled || !selectedFiles.length}
            onPress={() => setBulkConfirmDelete(true)}
            style={({ pressed }) => [
              styles.center,
              {
                minHeight: 48,
                borderRadius: 14,
                backgroundColor: theme.error,
                opacity: selectionDisabled || !selectedFiles.length ? 0.45 : pressed ? 0.8 : 1,
              },
            ]}>
            <ThemedText type="smallBold" style={{ color: theme.onButton }}>
              {bulkAction === 'delete' ? 'Deleting…' : 'Delete'}
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </View>
  ) : undefined}>
    {selectionMode ? (
      <View style={[card, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, minHeight: 50, gap: 8 }]}>
        <ThemedText type="smallBold" accessibilityLiveRegion="polite" style={{ flex: 1 }}>
          {selectedFiles.length} selected
        </ThemedText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={allVisibleSelected ? 'Deselect All' : 'Select All'}
          disabled={selectionDisabled || !results.length}
          onPress={toggleSelectAll}
          style={{ paddingVertical: 8, paddingHorizontal: 8, opacity: selectionDisabled || !results.length ? 0.5 : 1 }}>
          <ThemedText type="smallBold" themeColor="accent">
            {allVisibleSelected ? 'Deselect All' : 'Select All'}
          </ThemedText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel selection"
          disabled={selectionDisabled}
          onPress={cancelSelection}
          style={{ paddingVertical: 8, paddingLeft: 8, opacity: selectionDisabled ? 0.5 : 1 }}>
          <ThemedText type="smallBold" themeColor="textSecondary">Cancel</ThemedText>
        </Pressable>
      </View>
    ) : (
      <FormInput label="Search documents..." icon={require('@/assets/images/dashboard/search.png')} value={search} onChangeText={setSearch} returnKeyType="search" clearButtonMode="while-editing" />
    )}
    {bulkNotice && (
      <View style={[card, { padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }]}>
        <ThemedText
          type="small"
          accessibilityLiveRegion="polite"
          themeColor={bulkNotice.tone === 'error' ? 'error' : bulkNotice.tone === 'warning' ? 'warning' : 'success'}
          style={{ flex: 1 }}>
          {bulkNotice.text}
        </ThemedText>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss message" onPress={() => setBulkNotice(undefined)} style={{ padding: 4 }}>
          <Glyph ios="xmark" icon="close" size={16} color={theme.textSecondary} />
        </Pressable>
      </View>
    )}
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
          {loading ? 'Loading documents…' : searching ? 'Searching…' : results.length === files.length ? `${files.length} ${files.length === 1 ? 'document' : 'documents'}` : `${results.length} of ${files.length} documents`}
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
    {showBatchCard && (
      <View style={[card, { padding: 12, gap: 8 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            {activeBatchCount > 0 && <ActivityIndicator size="small" color={theme.accent} />}
            <ThemedText type="smallBold" style={{ flex: 1 }}>
              {activeBatchCount > 0
                ? `Uploading ${completedBatchCount + failedBatchCount + 1} of ${batch.length}…`
                : `${failedBatchCount} ${failedBatchCount === 1 ? 'upload' : 'uploads'} failed`}
            </ThemedText>
          </View>
          {activeBatchCount === 0 && failedBatchCount > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss upload status" onPress={dismissBatch} style={{ paddingVertical: 4, paddingLeft: 8 }}>
              <ThemedText type="smallBold" themeColor="accent">Dismiss</ThemedText>
            </Pressable>
          )}
        </View>
        {visibleBatch.map(item => {
          const procStatus = item.documentId ? vaultRowStatus(undefined, processing[item.documentId]) : undefined;
          const label = item.status === 'uploading'
            ? 'Uploading…'
            : item.status === 'pending'
              ? 'Waiting…'
              : item.status === 'error'
                ? item.error ?? 'Upload failed'
                : item.status === 'duplicate' ? 'Already in Vault' : procStatus?.label ?? 'Ready';
          return (
            <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: 1, borderColor: theme.divider, paddingTop: 6 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText numberOfLines={1} style={Typography.caption}>{item.file.name}</ThemedText>
                <ThemedText numberOfLines={1} style={Typography.compact} themeColor={item.status === 'error' ? 'error' : 'textSecondary'}>
                  {label}
                </ThemedText>
              </View>
              {item.status === 'duplicate' && item.documentId && <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/documents/viewer', params: { id: item.documentId! } })}><ThemedText type="smallBold" themeColor="accent">Open Existing Document</ThemedText></Pressable>}
              {item.status === 'error' && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Retry ${item.file.name}`} onPress={() => retryBatchItem(item.id)} style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: theme.accent }}>
                  <ThemedText type="smallBold" themeColor="accent">Retry</ThemedText>
                </Pressable>
              )}
            </View>
          );
        })}
      </View>
    )}
    {duplicateNotices.map(item => <View key={item.id} style={[card, { padding: 12, gap: 6 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <ThemedText numberOfLines={2} style={{ flex: 1 }} type="small">{item.file.name} · Already in Vault</ThemedText>
        <Pressable accessibilityRole="button" accessibilityLabel="Close duplicate notice" onPress={() => dismissDuplicate(item.id)}><Glyph ios="xmark" icon="close" size={18} color={theme.textSecondary} /></Pressable>
      </View>
      {item.documentId && <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/documents/viewer', params: { id: item.documentId! } })}><ThemedText type="smallBold" themeColor="accent">Open Existing Document</ThemedText></Pressable>}
    </View>)}
    <DocumentStatus loading={loading} error={error} retry={() => void refresh()} />
    {cleanupPending && <View style={[card, { padding: 12, gap: 8 }]}><ThemedText themeColor="warning">Some file cleanup is pending. Retry when connected.</ThemedText><Button label="Retry Cleanup" disabled={busy} variant="outline" onPress={() => void retryCleanup()} /></View>}
    <View style={{ gap: Spacing.two }}>
      {results.map(file => (
        <FileRow
          key={file.id}
          file={file}
          processingState={processing?.[file.id]}
          matchHint={matchHintFor(file.id)}
          selectionMode={selectionMode}
          selected={selectedIds.has(file.id)}
          onLongPress={() => selectionMode ? toggleSelected(file) : enterSelection(file)}
          onReview={() => { Keyboard.dismiss(); router.push({ pathname: '/documents/review', params: { id: file.id } }); }}
          onPress={() => {
            Keyboard.dismiss();
            if (selectionMode) toggleSelected(file);
            else router.push({ pathname: '/documents/viewer', params: { id: file.id } });
          }}
        />
      ))}
      {!loading && !error && !searching && !results.length && (
        files.length ? (
          <EmptyState
            ios="magnifyingglass"
            icon="search"
            title="No matching documents"
            description={search.trim() ? `No documents matched “${search.trim()}”.` : 'Try another search or category.'}
            actionLabel={search.trim() ? 'Clear search' : 'Show all documents'}
            onAction={() => {
              if (search.trim()) setSearch('');
              else setFilter('All');
            }}
          />
        ) : (
          <EmptyState
            ios="doc.text"
            icon="description"
            title="No documents yet"
            description="Upload PDFs or photos to keep them organised and searchable."
            actionLabel="Upload Document"
            actionVariant="primary"
            onAction={upload}
          />
        )
      )}
    </View>
    <CategoryFilterSheet
      visible={filterOpen}
      selected={filter}
      counts={counts}
      onSelect={setFilter}
      onClose={() => setFilterOpen(false)}
    />
    {bulkConfirmDelete && (
      <Dialog
        title={`Delete ${selectedFiles.length} ${selectedFiles.length === 1 ? 'Document' : 'Documents'}?`}
        cancel="Cancel"
        close={() => { if (!bulkLock.current) setBulkConfirmDelete(false); }}>
        <ThemedText>
          Delete {selectedFiles.length} selected {selectedFiles.length === 1 ? 'document and its stored file' : 'documents and their stored files'}? Extracted fields, document chunks and health measurements linked to them will also be removed. Accepted profile information and linked reminders are preserved with the document link cleared.
        </ThemedText>
        {selectedFiles.some(file => file.processing_status === 'processing' || processing[file.id]?.running) && (
          <ThemedText type="small" themeColor="warning">
            Documents still processing will be skipped.
          </ThemedText>
        )}
        <Button label={bulkAction === 'delete' ? 'Deleting…' : 'Confirm Deletion'} disabled={bulkAction === 'delete'} onPress={() => void confirmBulkDelete()} />
      </Dialog>
    )}
  </DocumentScreen>;
}
