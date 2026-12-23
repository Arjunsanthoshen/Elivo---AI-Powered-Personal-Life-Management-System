import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { formatUploaded, statusLabel } from '@/components/documents/data';
import { downloadDocumentFile, openDocumentFile, shareDocumentFile } from '@/components/documents/device-files';
import { fileType } from '@/components/documents/file-type';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { DocumentImagePreview } from '@/components/documents/image-preview';
import { DocumentPdfPreview } from '@/components/documents/pdf-preview';
import { signedDocumentUrl } from '@/components/documents/service';
import { CategoryPicker, DocumentStatus, icons } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { processingLabel } from '@/components/documents/processing';
import { ViewerMenu, type ViewerAction } from '@/components/documents/viewer-menu';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const HEADER_HEIGHT = 56;

function ViewerHeader({ title, menuOpen, openMenu, disabled }: {
  title: string;
  menuOpen?: boolean;
  openMenu?: () => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.header, { borderColor: theme.divider, backgroundColor: theme.background }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.canGoBack() ? router.back() : router.replace('/documents')} style={styles.control}>
        <Glyph ios="chevron.left" icon="arrow_back" size={24} color={theme.icon} />
      </Pressable>
      <ThemedText accessibilityRole="header" accessibilityLabel={title} numberOfLines={1} style={[Typography.heading, { flex: 1, minWidth: 0 }]}>{title}</ThemedText>
      {openMenu && <Pressable
        accessibilityRole="button"
        accessibilityLabel="Document actions"
        accessibilityState={{ expanded: menuOpen, disabled }}
        disabled={disabled}
        onPress={openMenu}
        style={({ pressed }) => [styles.control, { borderRadius: 24 }, (pressed || menuOpen) && { backgroundColor: theme.backgroundSelected }, disabled && { opacity: 0.5 }]}>
        <View style={Platform.OS === 'ios' ? { transform: [{ rotate: '90deg' }] } : undefined}>
          <Glyph ios="ellipsis" icon="more_vert" size={24} color={theme.icon} />
        </View>
      </Pressable>}
    </View>
  );
}

export default function Viewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const { files, loading, error, refresh, busy, edit, remove, processing: processingStates, checkProcessing, startProcessing } = useVault();
  const file = files.find(item => item.id === id);
  const processingState = processingStates[id];
  const [zoom, setZoom] = useState(false);
  const [previewFocused, setPreviewFocused] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [panel, setPanel] = useState<'edit' | 'delete'>();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [categoryEdited, setCategoryEdited] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [actionNotice, setActionNotice] = useState<string>();
  const [fileAction, setFileAction] = useState<'open' | 'share' | 'download'>();
  const lock = useRef(false);
  const theme = useTheme();
  const card = useCardStyle();
  const format = fileType(file?.mime_type, file?.name, file?.storage_path);
  const image = format.kind === 'image';
  const pdf = format.kind === 'pdf';
  const closeMenu = useCallback(() => setMenuOpen(false), [setMenuOpen]);
  useFocusEffect(useCallback(() => { void refresh(); if (id) checkProcessing(id); }, [refresh, checkProcessing, id]));
  // Stack screens can remain mounted while another document or review is open.
  // Dispose native downloads/WebViews on blur, and get a fresh URL on return.
  useFocusEffect(useCallback(() => {
    setPreviewFocused(true);
    return () => setPreviewFocused(false);
  }, [setPreviewFocused]));

  if (!file) return <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
    <ViewerHeader title="Document" />
    <View style={styles.unavailable}>
      <DocumentStatus loading={loading} error={error} retry={() => void refresh()} />
      {!loading && !error && <ThemedText>Document unavailable. Return to the vault to select a document.</ThemedText>}
      <Button label="Back to Vault" variant="outline" onPress={() => router.dismissTo('/documents')} />
    </View>
  </SafeAreaView>;
  const current = file;

  async function performFileAction(action: 'open' | 'share' | 'download') {
    if (lock.current || busy) return;
    lock.current = true; setFileAction(action); setActionError(undefined); setActionNotice(undefined);
    try {
      const signed = await signedDocumentUrl(userId, current.id, action === 'download' && Platform.OS === 'web');
      if (action === 'download') {
        const saved = await downloadDocumentFile(current, signed);
        if (saved) setActionNotice(Platform.OS === 'web' ? 'Download started in your browser.' : 'Document saved to your selected location.');
      } else if (action === 'share') await shareDocumentFile(current, signed);
      else await openDocumentFile(current, signed);
    } catch {
      setActionError(action === 'download' ? 'Couldn’t save the document. Check your connection and selected location, then try again.' : action === 'share' ? 'Couldn’t share the file. Try again.' : 'Couldn’t open the file. Try again or download it to open with an installed document viewer.');
    }
    finally { lock.current = false; setFileAction(undefined); }
  }
  async function save() {
    if (!title.trim() || lock.current || busy) return;
    lock.current = true; setActionError(undefined);
    try { await edit(current.id, title, categoryEdited ? category : undefined); setPanel(undefined); }
    catch { setActionError('Couldn’t confirm changes were saved. Try again.'); }
    finally { lock.current = false; }
  }
  async function confirmDelete() {
    if (lock.current || busy) return;
    lock.current = true; setActionError(undefined);
    try { await remove(current); router.dismissTo('/documents'); }
    catch { setActionError('Couldn’t confirm deletion. Refresh and try again. Any remaining file cleanup can be retried from the vault.'); }
    finally { lock.current = false; }
  }
  function selectAction(action: ViewerAction) {
    if (lock.current || busy) return;
    setActionError(undefined); setActionNotice(undefined);
    if (action === 'share' || action === 'download') void performFileAction(action);
    else if (action === 'review') router.push({ pathname: '/documents/review', params: { id: current.id } });
    else if (action === 'reprocess') {
      if (current.processing_status !== 'processing' && !processingState?.running) {
        startProcessing(current.id, true);
        setActionNotice('Reprocessing started.');
      }
    }
    else if (action === 'edit') { setTitle(current.name); setCategory(current.category); setCategoryEdited(false); setPanel('edit'); }
    else if (current.processing_status !== 'processing' && !processingState?.running) setPanel('delete');
  }
  const disabled = busy || !!fileAction;
  const processing = current.processing_status === 'processing' || !!processingState?.running;
  const actionProgress = fileAction === 'open' ? 'Opening document…' : fileAction === 'share' ? 'Preparing to share…' : 'Downloading document…';

  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
    <View style={styles.screen}>
      <View style={{ flex: 1 }} accessibilityElementsHidden={menuOpen} importantForAccessibility={menuOpen ? 'no-hide-descendants' : 'auto'}>
        <ViewerHeader title={current.name} menuOpen={menuOpen} openMenu={() => setMenuOpen(true)} disabled={disabled} />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {(fileAction || actionNotice || (!panel && actionError)) && <View style={[card, { padding: 12, gap: 4 }]}>
            {fileAction && <View style={styles.statusRow}>
              <ActivityIndicator color={theme.accent} /><ThemedText type="small" accessibilityLiveRegion="polite">{actionProgress}</ThemedText>
            </View>}
            {actionNotice && <ThemedText type="small" accessibilityLiveRegion="polite" themeColor="success">{actionNotice}</ThemedText>}
            {!panel && actionError && <ThemedText themeColor="error" type="small" accessibilityRole="alert">{actionError}</ThemedText>}
          </View>}
          {image || pdf ? (
            <View style={[styles.preview, { backgroundColor: theme.backgroundElement, borderColor: theme.divider }]}>
              {previewFocused && (pdf ? <DocumentPdfPreview key={`${userId}/${current.id}/${current.storage_path}`} userId={userId} file={current} zoom={zoom} />
                : <DocumentImagePreview key={`${userId}/${current.id}/${current.storage_path}`} userId={userId} file={current} zoom={zoom} />)}
              <View style={[styles.viewerControls, { backgroundColor: theme.card, borderColor: theme.divider }]}>
                <Pressable accessibilityRole="button" accessibilityLabel="Open document" disabled={disabled} onPress={() => void performFileAction('open')} style={[styles.openControl, disabled && { opacity: 0.5 }]}>
                  <Glyph ios="arrow.up.right.square" icon="open_in_new" size={20} color={theme.accent} />
                  <ThemedText type="smallBold" themeColor="accent">Open</ThemedText>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={zoom ? 'Reset zoom' : pdf ? 'Zoom PDF' : 'Zoom image'} accessibilityState={{ selected: zoom }} onPress={() => setZoom(!zoom)} style={styles.control}>
                  <Glyph ios={zoom ? 'minus.magnifyingglass' : 'plus.magnifyingglass'} icon={zoom ? 'zoom_out' : 'zoom_in'} size={24} color={theme.icon} />
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={[styles.preview, styles.center, { backgroundColor: theme.backgroundElement, borderColor: theme.divider, padding: 24, gap: 12 }]}>
              <FileTypeIcon mimeType={current.mime_type} name={current.name} storagePath={current.storage_path} size={76} />
              <ThemedText style={Typography.heading}>{format.label === 'FILE' ? 'Document' : `${format.label} document`}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>Open the file in your device’s document viewer.</ThemedText>
              <Button label={fileAction === 'open' ? 'Opening…' : 'Open Document'} disabled={disabled} icon={icons.open} onPress={() => void performFileAction('open')} />
            </View>
          )}
          <View style={[styles.metadata, { borderColor: theme.divider }]}>
            {(image || pdf) && <FileTypeIcon mimeType={current.mime_type} name={current.name} storagePath={current.storage_path} />}
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <ThemedText type="smallBold">{format.label} · {current.category} · {current.size}</ThemedText>
              <ThemedText themeColor="textSecondary" style={Typography.caption}>Uploaded {formatUploaded(current.uploaded_at)} · {processingState ? processingLabel(processingState.stage) : statusLabel(current.processing_status)}</ThemedText>
              {processingState?.error && <ThemedText themeColor="error" style={Typography.caption}>Processing needs attention</ThemedText>}
              {!!current.family_profile_id && <ThemedText themeColor="textSecondary" style={Typography.caption}>Linked to a family profile</ThemedText>}
              {processing && <ThemedText themeColor="textSecondary" style={Typography.caption}>Wait for processing to finish before deleting.</ThemedText>}
            </View>
          </View>
        </ScrollView>
      </View>
      {menuOpen && <ViewerMenu top={HEADER_HEIGHT} close={closeMenu} select={selectAction} canDelete={!processing && !disabled} canReprocess={!processing && !disabled} />}
    </View>
    {panel && <Dialog title={panel === 'edit' ? 'Edit Document' : 'Delete Document?'} cancel="Cancel" close={() => { if (!busy && !lock.current) setPanel(undefined); }}>
      {panel === 'edit' ? <><FormInput label="Document title" icon={icons.edit} value={title} onChangeText={setTitle} maxLength={200} editable={!busy} /><CategoryPicker value={categoryEdited ? category : current.category} change={value => { setCategory(value); setCategoryEdited(true); }} disabled={busy} /><Button label={busy ? 'Saving…' : 'Save Changes'} disabled={busy || !title.trim()} onPress={() => void save()} /></> : <>
        <ThemedText>Delete {current.name} and its stored file? Extracted fields, document chunks and health measurements linked to it will also be removed. Linked reminders and profile items are retained with the document link cleared.</ThemedText>
        <Button label={busy ? 'Deleting…' : 'Confirm Deletion'} disabled={busy} onPress={() => void confirmDelete()} />
      </>}
      {actionError && <ThemedText themeColor="error" accessibilityRole="alert">{actionError}</ThemedText>}
    </Dialog>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', height: HEADER_HEIGHT, gap: 8, paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  control: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 1, padding: Spacing.two, gap: Spacing.two },
  preview: { flex: 1, minHeight: 260, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: 'hidden' },
  center: { justifyContent: 'center', alignItems: 'center' },
  viewerControls: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8 },
  openControl: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metadata: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, gap: 12, borderTopWidth: StyleSheet.hairlineWidth },
  unavailable: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: Spacing.three, gap: 14 },
});
