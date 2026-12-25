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
import { ReminderTimePicker } from '@/components/reminders/time-picker';
import { dayNumberFromIso, reminderDuplicateKey } from '@/components/reminders/data';
import { useNotifications } from '@/components/notifications/store';
import { useReminders } from '@/components/reminders/store';
import { useProfile } from '@/components/profile/provider';
import { loadDocumentReconciliation, saveDocumentReview, ReconciliationError, type ReconciliationProposal, type ReconciliationResult, type ReviewBatch, type ReviewChange, type ReminderDecision } from '@/components/profile/reconciliation';
import { ThemedText } from '@/components/themed-text';
import { Controls, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { formatDisplayDate, parseDisplayDate, localDateTimeWithOffset, todayIsoLocal } from '@/lib/date';

type Tab = 'needs_review' | 'matched';
type Draft = { title?: string; time?: string; value?: string; removed?: boolean; replace?: boolean };
const EXPIRY_FIELDS = new Set(['expiry_date', 'non_transport_valid_until', 'transport_valid_until']);
const classification = (name: string) => ['document_classification', 'document_parent_classification', 'document_subtype'].includes(name);
const comparison = (field: string, value: string) => {
  const clean = value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  if (field === 'phone') return clean.replace(/[+()\s-]/g, '');
  if (field.endsWith('_number') || field === 'postal_code') return clean.replace(/[\s-]/g, '');
  if (field.includes('address')) return clean.replace(/[,;.]/g, ' ').replace(/\s+/g, ' ').trim();
  if (field === 'email') return value.trim();
  if (field === 'full_name' || field === 'first_name' || field === 'last_name') {
    return clean
      .replace(/^(?:mr|mrs|ms|miss|mx|dr|prof|shri|smt|kum|kumari|master|er|adv)\.?\s+(?=\S)/, '')
      .replace(/[,.;]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return clean;
};

export default function Review() {
  const { id, autoSkip } = useLocalSearchParams<{ id: string; autoSkip?: string }>();
  const userId = useSession().session?.user.id ?? '';
  const { files, refresh, processing, startProcessing, checkProcessing } = useVault();
  const { reload: reloadProfile } = useProfile();
  const { markDocumentNotificationsRead } = useNotifications();
  const { items: existingReminders = [], refresh: refreshReminders } = useReminders();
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
  const autoNavigationPending = useRef(autoSkip === '1');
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
        if (autoNavigationPending.current && !processingState?.error && next.needs_review === false && !next.reminder_proposals?.length) {
          router.replace({ pathname: '/documents/viewer', params: { id } });
        }
        autoNavigationPending.current = false;
        setDrafts(previous => Object.fromEntries(Object.entries(previous).map(([id, draft]) => [id, { ...draft, replace: false }])));
      }
    } catch (e) {
      if (current === generation.current) setError(e instanceof Error ? e.message : 'Couldn’t retrieve document details. Try again.');
    } finally { if (current === generation.current) setLoading(false); }
  }, [id, processingState?.error, userId]);
  useFocusEffect(useCallback(() => { if (id) checkProcessing(id); void refresh(); }, [checkProcessing, id, refresh]));
  // A completed processing run (including reprocessing) gets a fresh snapshot.
  useFocusEffect(useCallback(() => {
    if (showReview) void load();
    return () => { generation.current++; };
  }, [load, showReview]));

  const rawFields = result?.fields ?? [];
  const proposals = new Map(result?.suggestions.map(item => [item.id, item]));
  const reminderExpiryFieldIds = new Set(
    (result?.reminder_proposals ?? [])
      .map(proposal => proposal.field_id)
      .filter(fieldId => {
        const source = rawFields.find(item => item.id === fieldId);
        return source ? EXPIRY_FIELDS.has(source.field_name) && !proposals.has(fieldId) : false;
      }),
  );
  const fields = documentFieldsForReview(rawFields);
  const type = fields.find(field => classification(field.field_name));
  const otherFields = fields.filter(field => !classification(field.field_name));
  const routineIds = new Set(result?.routine_fields ?? []);
  const routine = otherFields.filter(field => routineIds.has(field.id));
  const lowValue = otherFields.filter(field => proposals.get(field.id)?.state !== 'matching' && (reminderExpiryFieldIds.has(field.id) || !routineIds.has(field.id) || (field.review_status === 'verified' && !proposals.has(field.id))));
  const removed = otherFields.filter(field => drafts[field.id]?.removed || (field.review_status === 'dismissed' && drafts[field.id]?.removed !== false));
  const isRemoved = (field: DocumentField) => removed.some(item => item.id === field.id);
  const matched = otherFields.filter(field => !isRemoved(field) && proposals.get(field.id)?.state === 'matching');
  const needsReview = routine.filter(field => !isRemoved(field) && !reminderExpiryFieldIds.has(field.id) && proposals.get(field.id)?.state !== 'matching' && !(field.review_status === 'verified' && !proposals.has(field.id)));
  const displayedTitle = titleDraft ?? file?.title ?? '';
  const displayedCategory = categoryDraft ?? file?.category ?? '';
  const suggestedTitle = suggestDocumentTitle(rawFields, file?.title);
  const valueFor = (field: DocumentField) => drafts[field.id]?.value ?? documentReviewInitialValue(field);
  function updateDraft(id: string, patch: Draft) {
    setDrafts(previous => ({ ...previous, [id]: { ...previous[id], ...patch } }));
    setFieldErrors(previous => { const next = { ...previous }; delete next[id]; return next; });
  }
  const conflicting = (field: DocumentField, proposal?: ReconciliationProposal) => {
    if (!proposal?.current_value) return false;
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
  const existingReminderKeys = new Set(
    existingReminders.map(item => reminderDuplicateKey(item.title, item.due, item.familyProfileId ?? null)),
  );
  const isDuplicateProposal = (proposal: NonNullable<ReconciliationResult['reminder_proposals']>[number]) => {
    const draft = drafts[proposal.id];
    if (draft?.removed) return false;
    const title = (draft?.title ?? proposal.title).trim();
    const date = parseDisplayDate(draft?.value ?? formatDisplayDate(proposal.date, proposal.raw_date));
    const due = dayNumberFromIso(date);
    if (!title || due === null) return false;
    return existingReminderKeys.has(reminderDuplicateKey(title, due, result?.family_profile_id ?? null));
  };

  async function save() {
    if (lock.current || editDisabled || !result?.snapshot || !userId || !id) return;
    const errors: Record<string, string> = {};
    const changes: ReviewChange[] = [];
    const reminders: ReminderDecision[] = [];
    for (const proposal of result.reminder_proposals ?? []) {
      const draft = drafts[proposal.id];
      if (draft?.removed || isDuplicateProposal(proposal)) {
        // Skip duplicate reminders so saving the rest of the review is never blocked.
        reminders.push({ id: proposal.id, action: 'remove' });
        continue;
      }
      const title = (draft?.title ?? proposal.title).trim();
      const date = parseDisplayDate(draft?.value ?? formatDisplayDate(proposal.date, proposal.raw_date));
      const time = (draft?.time ?? proposal.time ?? proposal.raw_time ?? '').trim();
      const scheduled = date && time ? localDateTimeWithOffset(date, time) : undefined;
      if (!title) errors[proposal.id] = 'Enter a reminder title.';
      else if (!date) errors[proposal.id] = 'Enter a valid DD-MM-YYYY date or remove this reminder.';
      else if ((proposal.raw_time !== undefined || time) && !scheduled) errors[proposal.id] = 'Select a valid time' + (proposal.raw_time !== undefined ? ' or remove this reminder.' : ' or clear it.');
      else if (scheduled ? Date.parse(scheduled) <= Date.now() : date <= todayIsoLocal()) {
        errors[proposal.id] = 'Choose a future date and time, or remove this reminder.';
      } else reminders.push({ id: proposal.id, action: 'accept', date, ...(draft?.title !== undefined && { title }),
        ...(scheduled && { scheduled_at: scheduled }) });
    }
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
    const body = { snapshot: result.snapshot, changes, ...(result.reminder_proposals?.length && { reminders }), ...(titleDraft !== undefined && { title: titleDraft.trim() }), ...(categoryDraft !== undefined && { category: categoryDraft }) };
    const key = JSON.stringify(body);
    if (pendingRequest.current?.key !== key) pendingRequest.current = { key, batch: { ...body, request_id: randomUUID() } };
    Keyboard.dismiss(); lock.current = true; setSaving(true); setActionError(undefined);
    try {
      const saved = await saveDocumentReview(userId, id, pendingRequest.current!.batch);
      if (!saved.saved) throw new Error('Couldn’t confirm the save. Retry the same review.');
      reloadProfile(); void refreshReminders(); void refresh(); void markDocumentNotificationsRead(id); checkProcessing(id, true);
      const unsupportedProfileField = (saved.document_only_fields ?? []).find(name => result.suggestions.some(s => s.field_name === name));
      if (unsupportedProfileField) {
        setActionError(`${formatDocumentFieldLabel(unsupportedProfileField)} was saved to the document only and could not be applied to Personal Profile.`);
        return;
      }
      router.dismissTo('/documents');
    } catch (e) {
      if (e instanceof ReconciliationError) {
        if (e.status === 409 && e.message === 'Reminder already exists.') {
          void refreshReminders();
          const duplicateErrors: Record<string, string> = {};
          for (const proposal of result.reminder_proposals ?? []) {
            if (!drafts[proposal.id]?.removed) duplicateErrors[proposal.id] = 'Reminder already exists.';
          }
          setFieldErrors(duplicateErrors);
          if (Object.keys(duplicateErrors).length) {
            setActionError(undefined);
            return;
          }
        }
        setFieldErrors(e.fields);
        if (needsReview.some(field => e.fields[field.id])) setActiveTab('needs_review');
        else if (matched.some(field => e.fields[field.id])) setActiveTab('matched');
        if (lowValue.some(field => e.fields[field.id])) setShowAllDetails(true);
        if (e.status === 409 && e.message !== 'Reminder already exists.') setStale(true);
      }
      setActionError(e instanceof ReconciliationError && e.status === 0 ? 'Couldn’t confirm the save. Retry Save to confirm the same transaction.' : e instanceof Error ? e.message : 'Couldn’t confirm the save. Retry the same review.');
    } finally { lock.current = false; setSaving(false); }
  }

  function renderStatusBadge(kind: 'matched' | 'new' | 'conflict' | 'clarify' | 'saved') {
    const config = {
      matched: { label: 'Matched', color: theme.success, bg: theme.tile, ios: 'checkmark.circle.fill' as const, icon: 'check_circle' as const },
      new: { label: 'New Information', color: theme.info, bg: theme.backgroundElement, ios: 'plus.circle.fill' as const, icon: 'add_circle' as const },
      conflict: { label: 'Conflict', color: theme.warning, bg: theme.backgroundElement, ios: 'exclamationmark.triangle.fill' as const, icon: 'warning' as const },
      clarify: { label: 'Needs clarification', color: theme.warning, bg: theme.backgroundElement, ios: 'info.circle' as const, icon: 'info' as const },
      saved: { label: 'Saved', color: theme.textSecondary, bg: theme.backgroundElement, ios: 'checkmark' as const, icon: 'check' as const },
    }[kind];
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: 999,
          backgroundColor: config.bg,
          borderWidth: 1,
          borderColor: kind === 'saved' ? theme.divider : config.color,
          flexShrink: 0,
        }}>
        <Glyph ios={config.ios} icon={config.icon} size={13} color={config.color} />
        <ThemedText style={[Typography.compact, { color: config.color, fontWeight: '600' }]}>
          {config.label}
        </ThemedText>
      </View>
    );
  }

  function renderField(field: DocumentField, index: number) {
    const proposal = proposals.get(field.id);
    const label = formatDocumentFieldLabel(field.field_name);
    const date = isDateDocumentField(field.field_name, field.normalized_value ?? field.field_value);
    const conflict = conflicting(field, proposal) || !!fieldErrors[field.id]?.includes('conflict');
    const draft = drafts[field.id];
    const badgeKind = conflict
      ? 'conflict'
      : proposal?.state === 'matching' && draft?.value === undefined
        ? 'matched'
        : proposal?.state === 'new'
          ? 'new'
          : proposal?.state === 'needs_review'
            ? 'clarify'
            : !proposal && field.review_status === 'verified'
              ? 'saved'
              : undefined;
    return <View
      key={field.id}
      style={[
        { gap: 6, paddingTop: index > 0 ? 12 : 2 },
        index > 0 && { borderTopWidth: 1, borderColor: theme.divider },
        conflict && { borderLeftWidth: 3, borderLeftColor: theme.warning, paddingLeft: 10 },
      ]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <ThemedText style={[styles.label, { flex: 1, minWidth: 0 }]}>{label}</ThemedText>
        {badgeKind && renderStatusBadge(badgeKind)}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}><FormInput label={date ? `${label} (DD-MM-YYYY)` : label} icon={icons.edit} value={valueFor(field)} editable={!editDisabled} multiline={field.field_name.includes('address')} onChangeText={value => updateDraft(field.id, { value, replace: false })} error={fieldErrors[field.id]} /></View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${label}`} disabled={editDisabled} onPress={() => updateDraft(field.id, { removed: true })} style={[styles.center, { width: 38, height: 44 }]}><Glyph ios="xmark" icon="close" color={theme.textSecondary} size={19} /></Pressable>
      </View>
      {conflict && proposal?.current_value && <View style={{ gap: 6, paddingTop: 2, paddingBottom: 2 }}>
        <ThemedText type="small" themeColor="warning">Existing profile · {date ? formatDisplayDate(proposal.current_value, proposal.current_value) : proposal.current_value}</ThemedText>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable accessibilityRole="button" disabled={editDisabled} onPress={() => updateDraft(field.id, { removed: true })} style={[styles.center, { minHeight: 36, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: theme.divider, flex: 1 }]}><ThemedText type="smallBold" themeColor="accent">Keep existing</ThemedText></Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: !!draft?.replace }} disabled={editDisabled} onPress={() => updateDraft(field.id, { replace: !draft?.replace })} style={[styles.center, { minHeight: 36, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: draft?.replace ? theme.success : theme.accent, backgroundColor: draft?.replace ? theme.tile : 'transparent', flex: 1 }]}><ThemedText type="smallBold" themeColor={draft?.replace ? 'success' : 'accent'}>{draft?.replace ? 'Use edited value ✓' : 'Use edited value'}</ThemedText></Pressable>
        </View>
      </View>}
      {showAllDetails && (field.page_number != null || field.confidence_score != null) && <ThemedText type="small" themeColor="textSecondary">{[field.page_number != null ? `Page ${field.page_number}` : '', field.confidence_score != null ? `Confidence ${Math.round(field.confidence_score * 100)}%` : ''].filter(Boolean).join(' · ')}</ThemedText>}
    </View>;
  }

  return <DocumentScreen hero="review" footer={showReview ? <View style={{ flexDirection: 'row', gap: 8 }}>
    <View style={{ flex: 1 }}><Button label="Cancel" variant="outline" disabled={saving} onPress={cancel} /></View>
    <View style={{ flex: 1 }}><Button label={saving ? 'Saving…' : 'Save'} leading={<Glyph ios="square.and.arrow.down" icon="save" size={20} color={theme.onButton} />} disabled={editDisabled} onPress={() => void save()} /></View>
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
        {!!result.extraction_ambiguities?.length && <ThemedText themeColor="warning">Conflicting values detected for {result.extraction_ambiguities.map(formatDocumentFieldLabel).join(', ')}. Check the original document for clarification.</ThemedText>}
        {!!result.reminder_proposals?.length && result.reminder_proposals.map(proposal => {
          const draft = drafts[proposal.id];
          const timeValue = draft?.time ?? proposal.time ?? proposal.raw_time ?? '';
          return draft?.removed
            ? <View key={proposal.id} style={[card, { padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
              <ThemedText type="small" themeColor="textSecondary">Removed {draft?.title ?? proposal.title}</ThemedText>
              <Pressable accessibilityRole="button" disabled={editDisabled} onPress={() => updateDraft(proposal.id, { removed: false })}><ThemedText type="smallBold" themeColor="accent">Undo</ThemedText></Pressable>
            </View>
            : <View key={proposal.id} style={[card, { padding: 12, gap: 8 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <ThemedText type="smallBold">Detected Reminder</ThemedText>
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove reminder ${proposal.title}`} disabled={editDisabled} onPress={() => updateDraft(proposal.id, { removed: true })} style={[styles.center, { width: 34, height: 34, marginTop: -4, marginRight: -4 }]}>
                  <Glyph ios="xmark" icon="close" color={theme.textSecondary} size={19} />
                </Pressable>
              </View>
              <FormInput label="Reminder title" icon={icons.edit} value={draft?.title ?? proposal.title} editable={!editDisabled} maxLength={300} onChangeText={title => updateDraft(proposal.id, { title })} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <FormInput label="Date (DD-MM-YYYY)" icon={icons.calendar} value={draft?.value ?? formatDisplayDate(proposal.date, proposal.raw_date)} editable={!editDisabled} onChangeText={value => updateDraft(proposal.id, { value })} />
                </View>
                <ReminderTimePicker
                  label="Reminder time"
                  value={timeValue}
                  optional={proposal.raw_time === undefined}
                  disabled={editDisabled}
                  onChange={time => updateDraft(proposal.id, { time })}
                />
              </View>
              {isDuplicateProposal(proposal) && (
                <ThemedText type="small" themeColor="warning" accessibilityRole="alert">
                  Reminder already exists.
                </ThemedText>
              )}
              {fieldErrors[proposal.id] && !isDuplicateProposal(proposal) && <ThemedText type="small" themeColor="error" accessibilityRole="alert">{fieldErrors[proposal.id]}</ThemedText>}
            </View>;
        })}
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 6, padding: 4, backgroundColor: theme.backgroundElement, borderRadius: Controls.radius }}>
          {([
            ['needs_review', `Needs Review (${needsReview.length})`, 1.55],
            ['matched', `Matched (${matched.length})`, 0.95],
          ] as const).map(([key, label, weight]) => {
            const selected = activeTab === key;
            const primary = key === 'needs_review';
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setActiveTab(key)}
                style={[
                  styles.center,
                  {
                    flex: weight,
                    minHeight: primary ? 42 : 40,
                    paddingHorizontal: primary ? 12 : 8,
                    borderRadius: Controls.radius - 3,
                    backgroundColor: selected ? theme.button : 'transparent',
                    ...(primary && !selected && { borderWidth: 1, borderColor: theme.accent }),
                  },
                ]}>
                <ThemedText
                  type={primary ? 'smallBold' : 'small'}
                  numberOfLines={1}
                  themeColor={selected ? 'onButton' : primary ? 'accent' : 'textSecondary'}
                  style={primary ? { fontWeight: '700' } : undefined}>
                  {label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
        <View style={[card, { padding: 12, gap: 12 }]}>
          {(activeTab === 'needs_review' ? needsReview : matched).map((field, index) => renderField(field, index))}
          {!(activeTab === 'needs_review' ? needsReview : matched).length && <ThemedText type="small" themeColor="textSecondary">{activeTab === 'needs_review' ? 'No additional fields to review.' : 'No extracted fields match existing trusted values.'}</ThemedText>}
        </View>
        {removed.some(field => drafts[field.id]?.removed) && <View style={{ gap: 4 }}>{removed.filter(field => drafts[field.id]?.removed).map(field => <View key={field.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}><ThemedText type="small" themeColor="textSecondary">Removed {formatDocumentFieldLabel(field.field_name)}</ThemedText><Pressable accessibilityRole="button" accessibilityLabel={`Undo removal of ${formatDocumentFieldLabel(field.field_name)}`} onPress={() => updateDraft(field.id, { removed: false })} disabled={editDisabled} style={{ paddingVertical: 6, paddingLeft: 12 }}><ThemedText type="smallBold" themeColor="accent">Undo</ThemedText></Pressable></View>)}</View>}
        {!!(lowValue.length || removed.some(field => field.review_status === 'dismissed')) && <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAllDetails }} onPress={() => setShowAllDetails(value => !value)} style={{ paddingVertical: 6, alignSelf: 'flex-start' }}><ThemedText style={Typography.link} themeColor="accent">{showAllDetails ? 'Hide Extracted Details' : `Show All Extracted Details (${lowValue.length + removed.filter(field => field.review_status === 'dismissed').length})`}</ThemedText></Pressable>}
        {showAllDetails && <View style={[card, { padding: 12, gap: 12 }]}>
          {lowValue.filter(field => !isRemoved(field)).map((field, index) => renderField(field, index))}
          {removed.filter(field => field.review_status === 'dismissed' && !drafts[field.id]?.removed).map(field => <View key={field.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}><ThemedText type="small" themeColor="textSecondary">Removed {formatDocumentFieldLabel(field.field_name)}</ThemedText><Pressable accessibilityRole="button" disabled={editDisabled} onPress={() => updateDraft(field.id, { removed: false })} style={{ paddingVertical: 6, paddingLeft: 12 }}><ThemedText type="smallBold" themeColor="accent">Restore</ThemedText></Pressable></View>)}
        </View>}
        {file && <CategoryPicker label="Category" helperText={categoryDraft === undefined && file.document_type !== PENDING_CATEGORY ? 'Auto-detected' : undefined} value={displayedCategory} change={setCategoryDraft} disabled={editDisabled} />}
      </>}
      {!!actionError && <ThemedText accessibilityRole="alert" themeColor="error">{actionError}</ThemedText>}
      {stale && <Button label="Reload Review" variant="outline" onPress={resetAndReload} />}
    </>}
  </DocumentScreen>;
}
