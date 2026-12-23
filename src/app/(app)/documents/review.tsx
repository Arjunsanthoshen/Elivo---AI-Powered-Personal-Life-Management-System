import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import {
  PENDING_CATEGORY, documentFieldsForReview, documentReviewDateError, documentReviewInitialValue,
  documentReviewValue, formatDocumentFieldLabel, formatDocumentFieldValue, isDateDocumentField,
  isFilenameLikeTitle, suggestDocumentTitle, type DocumentField,
} from '@/components/documents/data';
import { CategoryPicker, DocumentScreen, DocumentStatus, icons, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { ProcessingCard } from '@/components/documents/processing-card';
import { isProcessing } from '@/components/documents/processing';
import { FormInput } from '@/components/form-input';
import { useProfile } from '@/components/profile/provider';
import { loadDocumentReconciliation, saveDocumentReview, ReconciliationError, type ReconciliationProposal, type ReconciliationResult, type ReviewBatch, type ReviewChange } from '@/components/profile/reconciliation';
import { ThemedText } from '@/components/themed-text';
import { Controls, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { formatDisplayDate } from '@/lib/date';

type Tab = 'needs_review' | 'matched';
type Draft = { value?: string; removed?: boolean; replace?: boolean };
const classification = (name: string) => ['document_classification', 'document_parent_classification', 'document_subtype'].includes(name);
const comparison = (field: string, value: string) => {
  const clean = value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  if (field === 'phone') return clean.replace(/[+()\s-]/g, '');
  if (field.endsWith('_number') || field === 'postal_code') return clean.replace(/[\s-]/g, '');
  if (field.includes('address')) return clean.replace(/[,;.]/g, ' ').replace(/\s+/g, ' ').trim();
  if (field === 'email') return value.trim();
  return clean;
};

export default function Review() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useSession().session?.user.id ?? '';
  const { files, refresh, processing, startProcessing, checkProcessing } = useVault();
  const { reload: reloadProfile } = useProfile();
  const file = files.find(item => item.id === id);
  const processingState = processing[id];
  const [result, setResult] = useState<ReconciliationResult>();
  const [activeTab, setActiveTab] = useState<Tab>('needs_review');
  const [showAllDetails, setShowAllDetails] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [titleDraft, setTitleDraft] = useState<string>();
  const [categoryDraft, setCategoryDraft] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const pendingRequest = useRef<{ key: string; batch: ReviewBatch } | undefined>(undefined);
  const theme = useTheme();
  const card = useCardStyle();
  const analysisComplete = processingState?.stage === 'completed';
  const showReview = analysisComplete && !processingState?.running && !isProcessing(processingState?.stage);
  const editDisabled = saving || loading || !result?.snapshot || !!error || stale || !showReview;

  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true); setError(undefined);
    try {
      if (!userId || !id) throw new Error('Document unavailable.');
      const next = await loadDocumentReconciliation(userId, id);
      if (current === generation.current) {
        if (!next.snapshot) throw new Error('Restart the backend to enable atomic document review.');
        setResult(next); setStale(false);
        setDrafts(previous => Object.fromEntries(Object.entries(previous).map(([id, draft]) => [id, { ...draft, replace: false }])));
      }
    } catch (e) {
      if (current === generation.current) setError(e instanceof Error ? e.message : 'Couldn’t retrieve document details. Try again.');
    } finally { if (current === generation.current) setLoading(false); }
  }, [id, userId]);
  useFocusEffect(useCallback(() => { if (id) checkProcessing(id); void refresh(); }, [checkProcessing, id, refresh]));
  // A completed processing run (including reprocessing) gets a fresh snapshot.
  useFocusEffect(useCallback(() => {
    if (showReview) void load();
    return () => { generation.current++; };
  }, [load, showReview]));

  const rawFields = result?.fields ?? [];
  const proposals = new Map(result?.suggestions.map(item => [item.id, item]));
  const fields = documentFieldsForReview(rawFields);
  const type = fields.find(field => classification(field.field_name));
  const otherFields = fields.filter(field => !classification(field.field_name));
  const routineIds = new Set(result?.routine_fields ?? []);
  const routine = otherFields.filter(field => routineIds.has(field.id));
  const lowValue = otherFields.filter(field => !routineIds.has(field.id));
  const removed = otherFields.filter(field => drafts[field.id]?.removed || (field.review_status === 'dismissed' && drafts[field.id]?.removed !== false));
  const isRemoved = (field: DocumentField) => removed.some(item => item.id === field.id);
  const matched = routine.filter(field => !isRemoved(field) && proposals.get(field.id)?.state === 'matching');
  const needsReview = routine.filter(field => !isRemoved(field) && proposals.get(field.id)?.state !== 'matching');
  const displayedTitle = titleDraft ?? file?.title ?? '';
  const displayedCategory = categoryDraft ?? file?.category ?? '';
  const suggestedTitle = suggestDocumentTitle(rawFields);
  const valueFor = (field: DocumentField) => drafts[field.id]?.value ?? documentReviewInitialValue(field);
  function updateDraft(id: string, patch: Draft) {
    setDrafts(previous => ({ ...previous, [id]: { ...previous[id], ...patch } }));
    setFieldErrors(previous => { const next = { ...previous }; delete next[id]; return next; });
  }
  const conflicting = (field: DocumentField, proposal?: ReconciliationProposal) => {
    if (!proposal?.current_value) return false;
    if (proposal.state === 'historical' && drafts[field.id]?.value === undefined) return false;
    const current = isDateDocumentField(field.field_name, proposal.current_value) ? formatDisplayDate(proposal.current_value, proposal.current_value) : proposal.current_value;
    return comparison(field.field_name, valueFor(field)) !== comparison(field.field_name, current);
  };
  function cancel() {
    if (lock.current) return;
    Keyboard.dismiss();
    router.dismissTo('/documents');
  }
  function resetAndReload() {
    setDrafts({}); setTitleDraft(undefined); setCategoryDraft(undefined); setFieldErrors({}); setActionError(undefined);
    pendingRequest.current = undefined;
    void load();
  }
  async function save() {
    if (lock.current || editDisabled || !result?.snapshot || !userId || !id) return;
    const errors: Record<string, string> = {};
    const changes: ReviewChange[] = [];
    for (const field of otherFields) {
      const draft = drafts[field.id];
      if (!routineIds.has(field.id) && !draft) continue;
      if (field.review_status === 'dismissed' && !draft) continue;
      if (isRemoved(field)) {
        changes.push({ field_id: field.id, action: 'remove' }); continue;
      }
      const value = valueFor(field);
      const issue = !value.trim() ? 'Enter a value or remove this field.' : documentReviewDateError(field, value);
      const conflict = conflicting(field, proposals.get(field.id));
      if (issue || (conflict && !draft?.replace)) errors[field.id] = issue ?? 'Choose how to resolve this conflict.';
      changes.push({ field_id: field.id, action: 'accept', value: documentReviewValue(field, value), replace: !!draft?.replace });
    }
    if (titleDraft !== undefined && !titleDraft.trim()) errors.title = 'Enter a document title.';
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      if (needsReview.some(field => errors[field.id])) setActiveTab('needs_review');
      else if (matched.some(field => errors[field.id])) setActiveTab('matched');
      if (lowValue.some(field => errors[field.id])) setShowAllDetails(true);
      setActionError('Resolve the highlighted fields before saving.'); return;
    }
    const body = { snapshot: result.snapshot, changes, ...(titleDraft !== undefined && { title: titleDraft.trim() }), ...(categoryDraft !== undefined && { category: categoryDraft }) };
    const key = JSON.stringify(body);
    if (pendingRequest.current?.key !== key) pendingRequest.current = { key, batch: { ...body, request_id: randomUUID() } };
    Keyboard.dismiss(); lock.current = true; setSaving(true); setActionError(undefined);
    try {
      const saved = await saveDocumentReview(userId, id, pendingRequest.current!.batch);
      if (!saved.saved) throw new Error('Couldn’t confirm the save. Retry the same review.');
      reloadProfile(); void refresh(); router.dismissTo('/documents');
    } catch (e) {
      if (e instanceof ReconciliationError) {
        setFieldErrors(e.fields);
        if (needsReview.some(field => e.fields[field.id])) setActiveTab('needs_review');
        else if (matched.some(field => e.fields[field.id])) setActiveTab('matched');
        if (lowValue.some(field => e.fields[field.id])) setShowAllDetails(true);
        if (e.status === 409) setStale(true);
      }
      setActionError(e instanceof ReconciliationError && e.status === 0 ? 'Couldn’t confirm the save. Retry Save Changes to confirm the same transaction.' : e instanceof Error ? e.message : 'Couldn’t confirm the save. Retry the same review.');
    } finally { lock.current = false; setSaving(false); }
  }

  function renderField(field: DocumentField) {
    const proposal = proposals.get(field.id);
    const label = formatDocumentFieldLabel(field.field_name);
    const date = isDateDocumentField(field.field_name, field.normalized_value ?? field.field_value);
    const conflict = conflicting(field, proposal) || !!fieldErrors[field.id]?.includes('conflict');
    const draft = drafts[field.id];
    return <View key={field.id} style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <ThemedText style={styles.label}>{label}</ThemedText>
        {!proposal && field.review_status === 'verified' && <ThemedText type="small" themeColor="textSecondary">Saved</ThemedText>}
        {proposal?.state === 'historical' && <ThemedText type="small" themeColor="textSecondary">Previously accepted</ThemedText>}
        {proposal?.state === 'needs_review' && <ThemedText type="small" themeColor="warning">Needs clarification</ThemedText>}
        {proposal?.state === 'matching' && draft?.value === undefined && <Glyph ios="checkmark.circle" icon="check_circle" color={theme.success} size={18} />}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ flex: 1, minWidth: 0 }}><FormInput label={date ? `${label} (DD-MM-YYYY)` : label} icon={icons.edit} value={valueFor(field)} editable={!editDisabled} multiline={field.field_name.includes('address')} onChangeText={value => updateDraft(field.id, { value, replace: false })} error={fieldErrors[field.id]} /></View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${label}`} disabled={editDisabled} onPress={() => updateDraft(field.id, { removed: true })} style={[styles.center, { width: 38, height: 44 }]}><Glyph ios="xmark" icon="close" color={theme.textSecondary} size={19} /></Pressable>
      </View>
      {conflict && proposal?.current_value && <View style={{ gap: 5, paddingBottom: 4 }}>
        <ThemedText type="small" themeColor="warning">Existing profile · {date ? formatDisplayDate(proposal.current_value, proposal.current_value) : proposal.current_value}</ThemedText>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable accessibilityRole="button" disabled={editDisabled} onPress={() => updateDraft(field.id, { removed: true })} style={{ paddingVertical: 8, flex: 1 }}><ThemedText type="smallBold" themeColor="accent">Keep existing</ThemedText></Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: !!draft?.replace }} disabled={editDisabled} onPress={() => updateDraft(field.id, { replace: !draft?.replace })} style={{ paddingVertical: 8, flex: 1 }}><ThemedText type="smallBold" themeColor={draft?.replace ? 'success' : 'accent'}>{draft?.replace ? 'Use edited value ✓' : 'Use edited value'}</ThemedText></Pressable>
        </View>
      </View>}
      {showAllDetails && (field.page_number != null || field.confidence_score != null) && <ThemedText type="small" themeColor="textSecondary">{[field.page_number != null ? `Page ${field.page_number}` : '', field.confidence_score != null ? `Confidence ${Math.round(field.confidence_score * 100)}%` : ''].filter(Boolean).join(' · ')}</ThemedText>}
    </View>;
  }

  return <DocumentScreen hero="review" footer={showReview ? <View style={{ flexDirection: 'row', gap: 8 }}>
    <View style={{ flex: 1 }}><Button label="Cancel" variant="outline" disabled={saving} onPress={cancel} /></View>
    <View style={{ flex: 1 }}><Button label={saving ? 'Saving…' : 'Save Changes'} leading={<Glyph ios="square.and.arrow.down" icon="save" size={20} color={theme.onButton} />} disabled={editDisabled} onPress={() => void save()} /></View>
  </View> : undefined}>
    {(!showReview || processingState?.error) && <ProcessingCard state={processingState} onRetry={() => startProcessing(id, analysisComplete)} />}
    {showReview && <>
      {file && <View style={[card, { padding: 12, gap: 6 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><ThemedText style={styles.label}>Document title</ThemedText>{type && <ThemedText type="smallBold" themeColor="accent">{formatDocumentFieldValue(type.field_name, type.normalized_value ?? type.field_value)}</ThemedText>}</View>
        <FormInput label="Document title" icon={icons.edit} value={displayedTitle} editable={!editDisabled} maxLength={200} onChangeText={setTitleDraft} error={fieldErrors.title} />
        {suggestedTitle && isFilenameLikeTitle(file.title) && suggestedTitle !== displayedTitle.trim() && <><ThemedText type="small" themeColor="textSecondary">Suggested title · {suggestedTitle}</ThemedText><Button label="Use suggested title" variant="outline" disabled={editDisabled} onPress={() => setTitleDraft(suggestedTitle)} /></>}
      </View>}
      <DocumentStatus loading={loading} error={error} retry={() => void load()} />
      {result && !loading && !error && <>
        {result.family_profile_id && <ThemedText type="small" themeColor="textSecondary">Family profile · {result.subject_name ?? 'Family member'}</ThemedText>}
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 4, padding: 3, backgroundColor: theme.backgroundElement, borderRadius: Controls.radius }}>
          {([['needs_review', `Needs Review (${needsReview.length})`], ['matched', `Matched (${matched.length})`]] as const).map(([key,label]) => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: activeTab === key }} onPress={() => setActiveTab(key)} style={[styles.center, { flex: 1, minHeight: 38, borderRadius: Controls.radius - 3, backgroundColor: activeTab === key ? theme.button : 'transparent' }]}><ThemedText type="smallBold" themeColor={activeTab === key ? 'onButton' : 'textSecondary'}>{label}</ThemedText></Pressable>)}
        </View>
        <View style={[card, { padding: 12, gap: 10 }]}>
          {(activeTab === 'needs_review' ? needsReview : matched).map(renderField)}
          {!(activeTab === 'needs_review' ? needsReview : matched).length && <ThemedText type="small" themeColor="textSecondary">{activeTab === 'needs_review' ? 'No additional fields to review.' : 'No extracted fields match existing trusted values.'}</ThemedText>}
        </View>
        {removed.some(field => drafts[field.id]?.removed) && <View style={{ gap: 4 }}>{removed.filter(field => drafts[field.id]?.removed).map(field => <View key={field.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}><ThemedText type="small" themeColor="textSecondary">Removed {formatDocumentFieldLabel(field.field_name)}</ThemedText><Pressable accessibilityRole="button" accessibilityLabel={`Undo removal of ${formatDocumentFieldLabel(field.field_name)}`} onPress={() => updateDraft(field.id, { removed: false })} disabled={editDisabled} style={{ paddingVertical: 6, paddingLeft: 12 }}><ThemedText type="smallBold" themeColor="accent">Undo</ThemedText></Pressable></View>)}</View>}
        {!!(lowValue.length || removed.some(field => field.review_status === 'dismissed')) && <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAllDetails }} onPress={() => setShowAllDetails(value => !value)} style={{ paddingVertical: 6, alignSelf: 'flex-start' }}><ThemedText style={Typography.link} themeColor="accent">{showAllDetails ? 'Hide Extracted Details' : `Show All Extracted Details (${lowValue.length + removed.filter(field => field.review_status === 'dismissed').length})`}</ThemedText></Pressable>}
        {showAllDetails && <View style={[card, { padding: 12, gap: 10 }]}>
          {lowValue.filter(field => !isRemoved(field)).map(renderField)}
          {removed.filter(field => field.review_status === 'dismissed' && !drafts[field.id]?.removed).map(field => <View key={field.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}><ThemedText type="small" themeColor="textSecondary">Removed {formatDocumentFieldLabel(field.field_name)}</ThemedText><Pressable accessibilityRole="button" disabled={editDisabled} onPress={() => updateDraft(field.id, { removed: false })} style={{ paddingVertical: 6, paddingLeft: 12 }}><ThemedText type="smallBold" themeColor="accent">Restore</ThemedText></Pressable></View>)}
        </View>}
        {file && <CategoryPicker label="Category" helperText={categoryDraft === undefined && file.document_type !== PENDING_CATEGORY ? 'Auto-detected' : undefined} value={displayedCategory} change={setCategoryDraft} disabled={editDisabled} />}
      </>}
      {!!actionError && <ThemedText accessibilityRole="alert" themeColor="error">{actionError}</ThemedText>}
      {stale && <Button label="Reload Review" variant="outline" onPress={resetAndReload} />}
    </>}
  </DocumentScreen>;
}
