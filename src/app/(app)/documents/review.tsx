import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { type DocumentField, type ReviewStatus } from '@/components/documents/data';
import { listDocumentFields, saveDocumentField } from '@/components/documents/service';
import { DocumentScreen, DocumentStatus, FileRow, icons, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { ProcessingCard } from '@/components/documents/processing-card';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

type Draft = { value: string; status: ReviewStatus };
function initial(field: DocumentField): Draft { return { value: field.normalized_value ?? field.field_value, status: field.review_status === 'verified' || field.review_status === 'dismissed' ? field.review_status : 'pending' }; }
export default function Review() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession(); const userId = session?.user.id ?? '';
  const { files, refresh, processing, startProcessing, checkProcessing, version } = useVault(); const file = files.find(item => item.id === id);
  const processingState = processing[id];
  const [fields, setFields] = useState<DocumentField[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>(); const [saveError, setSaveError] = useState<string>();
  const [saving, setSaving] = useState(false); const lock = useRef(false); const generation = useRef(0);
  const focused = useRef(false);
  const theme = useTheme(); const card = useCardStyle();
  const load = useCallback(async () => {
    const current = ++generation.current; setLoading(true); setError(undefined);
    try { if (!userId || !id) throw new Error('Document unavailable'); const rows = await listDocumentFields(userId, id); if (current === generation.current) setFields(rows); }
    catch { if (current === generation.current) setError('Couldn’t retrieve extracted information. Try again.'); }
    finally { if (current === generation.current) setLoading(false); }
  }, [id, userId]);
  useFocusEffect(useCallback(() => { if (id) checkProcessing(id); void refresh(); }, [checkProcessing, id, refresh]));
  const analysisComplete = processingState?.stage === 'completed';
  useFocusEffect(useCallback(() => {
    focused.current = true;
    void load();
    return () => { focused.current = false; generation.current++; };
  }, [load]));
  useEffect(() => {
    if (focused.current) void load();
  }, [load, version, analysisComplete]);
  const changes = fields.filter(field => drafts[field.id] && (drafts[field.id].value !== initial(field).value || drafts[field.id].status !== initial(field).status));
  const invalid = changes.some(field => drafts[field.id].status === 'verified' && !drafts[field.id].value.trim());
  function change(field: DocumentField, patch: Partial<Draft>) { setDrafts(previous => ({ ...previous, [field.id]: { ...(previous[field.id] ?? initial(field)), ...patch } })); }
  async function save() {
    if (lock.current || invalid || !changes.length) return;
    Keyboard.dismiss(); lock.current = true; setSaving(true); setSaveError(undefined);
    try {
      for (const field of changes) {
        const draft = drafts[field.id];
        const saved = await saveDocumentField(userId, id, field.id, draft.value, draft.status);
        setFields(previous => previous.map(item => item.id === saved.id ? saved : item));
        setDrafts(previous => { const next = { ...previous }; delete next[field.id]; return next; });
      }
    } catch { setSaveError('Some decisions could not be saved. Successfully saved decisions are retained. Retry the remaining changes.'); }
    finally { lock.current = false; setSaving(false); }
  }
  return <DocumentScreen hero="review" footer={<View style={{ gap: 8 }}>
    {!!changes.length && <Button label={saving ? 'Saving…' : 'Save Review'} icon={icons.check} tintIcon disabled={saving || invalid} onPress={() => void save()} />}
    {!!changes.length && <Button label="Discard Unsaved Review Changes" variant="outline" disabled={saving} onPress={() => setDrafts({})} />}
    <Button label="Done" variant={changes.length ? 'outline' : 'primary'} disabled={saving || !!changes.length} onPress={() => router.dismissTo('/documents')} />
  </View>}>
    {file && <FileRow file={file} processingState={processingState} />}
    <ProcessingCard state={processingState} onRetry={() => startProcessing(id)} />
    <DocumentStatus loading={loading} error={error} retry={() => void load()} />
    {!loading && !error && !fields.length && <View style={[card, { padding: 14, gap: 6 }]}>
      <ThemedText type="smallBold">{processingState?.stage === 'completed' ? 'No additional extracted fields available' : 'Extracted information'}</ThemedText>
      <ThemedText themeColor="textSecondary">Saved fields will appear here when analysis is complete.</ThemedText>
      {file && <Button label="View Document" variant="outline" onPress={() => router.push({ pathname: '/documents/viewer', params: { id } })} />}
    </View>}
    {fields.map(field => {
      const draft = drafts[field.id] ?? initial(field);
      const color = draft.status === 'verified' ? theme.success : draft.status === 'dismissed' ? theme.textSecondary : theme.warning;
      return <View key={field.id} style={[card, { padding: 12, gap: Spacing.two }]}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}><ThemedText style={styles.label}>{field.field_name.replaceAll('_', ' ')}</ThemedText><ThemedText style={[Typography.caption, { fontWeight: '700', color, backgroundColor: color + '1C', borderRadius: 18, padding: 7 }]}>{draft.status}</ThemedText></View>
        <ThemedText type="small" themeColor="textSecondary">Extracted · {field.field_value}</ThemedText>
        {field.page_number != null && <ThemedText type="small" themeColor="textSecondary">Page {field.page_number}</ThemedText>}
        <FormInput label="Reviewed value" icon={icons.edit} value={draft.value} editable={!saving} onChangeText={value => change(field, {value, status:'pending'})} error={draft.status === 'verified' && !draft.value.trim() ? 'Required' : undefined} />
        <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1 }}><Button label="Reject" variant="outline" disabled={saving} onPress={() => change(field,{status:'dismissed'})} /></View><View style={{ flex: 1 }}><Button label="Verify" disabled={saving || !draft.value.trim()} onPress={() => change(field,{status:'verified'})} /></View></View>
        {draft.status !== 'pending' && <Button label="Mark Pending" variant="outline" disabled={saving} onPress={() => change(field,{status:'pending'})} />}
      </View>;
    })}
    {!!fields.length && <ThemedText type="small" themeColor="textSecondary">Review decisions update this document’s extracted fields. Personal profile changes require separate approval in Personal Profile.</ThemedText>}
    {!!saveError && <ThemedText accessibilityRole="alert" themeColor="error">{saveError}</ThemedText>}
  </DocumentScreen>;
}
