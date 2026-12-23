import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { formatDocumentFieldLabel, isDateDocumentField } from '@/components/documents/data';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { formatDisplayDate, parseDisplayDate } from '@/lib/date';
import {
  deleteTrustedItem,
  isAdditionalInfoItem,
  loadTrustedItems,
  updateTrustedItem,
  type TrustedItem,
} from './reconciliation';

const editIcon = require('@/assets/images/documents/edit.png');

export function TrustedItems({ familyId }: { familyId?: string }) {
  const owner = useSession().session?.user.id;
  const card = useCardStyle();
  const theme = useTheme();
  const [items, setItems] = useState<TrustedItem[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  const [editing, setEditing] = useState<TrustedItem | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const [draftContext, setDraftContext] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [confirmRemove, setConfirmRemove] = useState<TrustedItem | null>(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    setError(false);
    if (owner) {
      void loadTrustedItems(owner, familyId).then(
        result => { if (active) setItems(result); },
        () => { if (active) setError(true); },
      );
    }
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Retry counter intentionally reloads the focused screen.
  }, [owner, familyId, attempt]));

  if (error) {
    return (
      <View style={[card, { padding: 12, gap: 6 }]}>
        <ThemedText themeColor="error">Couldn’t load additional information.</ThemedText>
        <Button label="Retry" variant="outline" onPress={() => setAttempt(value => value + 1)} />
      </View>
    );
  }
  if (!items?.length) return null;

  // For family profiles, show all non-historical items (family has no Identity Documents editor).
  // For the user's own profile, exclude predefined profile & education fields to avoid duplicates.
  const additional = familyId
    ? items.filter(item => !item.historical)
    : items.filter(isAdditionalInfoItem);
  const history = items.filter(item => item.historical);

  if (!additional.length && !history.length) return null;

  function openEdit(item: TrustedItem) {
    const isDate = isDateDocumentField(item.field_name, item.value);
    setEditing(item);
    setDraftValue(isDate ? formatDisplayDate(item.value, item.value) : item.value);
    setDraftContext(item.context ?? '');
    setActionError(undefined);
  }

  async function submitEdit() {
    if (!owner || !editing || saving) return;
    const trimmed = draftValue.trim();
    if (!trimmed) {
      setActionError('Enter a value before saving.');
      return;
    }
    const isDate = isDateDocumentField(editing.field_name, editing.value);
    const serialized = isDate ? parseDisplayDate(trimmed) : trimmed;
    if (isDate && !serialized) {
      setActionError('Use a valid date in DD-MM-YYYY format.');
      return;
    }
    setSaving(true);
    setActionError(undefined);
    try {
      await updateTrustedItem(owner, editing.id, serialized!, draftContext.trim() || null, familyId);
      setEditing(null);
      setAttempt(value => value + 1);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Couldn’t save changes. Try again.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!owner || !confirmRemove || saving) return;
    setSaving(true);
    setActionError(undefined);
    try {
      await deleteTrustedItem(owner, confirmRemove.id, familyId);
      setConfirmRemove(null);
      setAttempt(value => value + 1);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Couldn’t remove this item. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={{ gap: 10 }}>
      {additional.length > 0 && (
        <View style={[card, { padding: 14, gap: 10 }]}>
          <ThemedText type="smallBold">Additional Information</ThemedText>
          {additional.map((item, index) => (
            <View
              key={item.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                borderTopWidth: index > 0 ? 1 : 0,
                borderColor: theme.divider,
                paddingTop: index > 0 ? 10 : 0,
              }}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <ThemedText type="small" themeColor="textSecondary">
                  {formatDocumentFieldLabel(item.field_name)}
                </ThemedText>
                <ThemedText style={Typography.link}>
                  {isDateDocumentField(item.field_name, item.value) ? formatDisplayDate(item.value, item.value) : item.value}
                </ThemedText>
                {!!item.context && (
                  <ThemedText type="small" themeColor="textSecondary">{item.context}</ThemedText>
                )}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Edit ${formatDocumentFieldLabel(item.field_name)}`}
                onPress={() => openEdit(item)}
                style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}>
                <Glyph ios="pencil" icon="edit" size={20} color={theme.accent} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${formatDocumentFieldLabel(item.field_name)}`}
                onPress={() => { setConfirmRemove(item); setActionError(undefined); }}
                style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}>
                <Glyph ios="trash" icon="delete" size={20} color={theme.textSecondary} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {history.length > 0 && (
        <View style={[card, { overflow: 'hidden' }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showHistory }}
            onPress={() => setShowHistory(value => !value)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 14,
              paddingVertical: 12,
              minHeight: 46,
            }}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              History ({history.length})
            </ThemedText>
            <Glyph
              ios={showHistory ? 'chevron.up' : 'chevron.down'}
              icon={showHistory ? 'expand_less' : 'expand_more'}
              size={20}
              color={theme.textSecondary}
            />
          </Pressable>
          {showHistory && (
            <View style={{ paddingHorizontal: 14, paddingBottom: 12, gap: 8 }}>
              <ThemedText type="small" themeColor="textSecondary">
                Previous values kept for reference only. Not used as current profile or autofill information.
              </ThemedText>
              {history.map(item => (
                <View key={item.id} style={{ borderTopWidth: 1, borderColor: theme.divider, paddingTop: 8, gap: 2 }}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {formatDocumentFieldLabel(item.field_name)}
                  </ThemedText>
                  <ThemedText themeColor="textSecondary">
                    {isDateDocumentField(item.field_name, item.value) ? formatDisplayDate(item.value, item.value) : item.value}
                  </ThemedText>
                  {!!item.context && (
                    <ThemedText type="small" themeColor="textSecondary">{item.context}</ThemedText>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {editing && (
        <Dialog
          title={`Edit ${formatDocumentFieldLabel(editing.field_name)}`}
          cancel="Cancel"
          close={() => { if (!saving) setEditing(null); }}>
          <FormInput
            label={isDateDocumentField(editing.field_name, editing.value) ? 'Value (DD-MM-YYYY)' : 'Value'}
            icon={editIcon}
            value={draftValue}
            editable={!saving}
            onChangeText={setDraftValue}
          />
          {editing.context !== null && (
            <FormInput
              label="Issuer / organization (optional)"
              icon={editIcon}
              value={draftContext}
              editable={!saving}
              onChangeText={setDraftContext}
            />
          )}
          {!!actionError && <ThemedText accessibilityRole="alert" type="small" themeColor="error">{actionError}</ThemedText>}
          <Button label={saving ? 'Saving…' : 'Save Changes'} disabled={saving} onPress={() => void submitEdit()} />
        </Dialog>
      )}

      {confirmRemove && (
        <Dialog
          title={`Remove ${formatDocumentFieldLabel(confirmRemove.field_name)}?`}
          cancel="Cancel"
          close={() => { if (!saving) setConfirmRemove(null); }}>
          <ThemedText>
            This removes the value from Additional Information. It will not delete any source document.
          </ThemedText>
          {!!actionError && <ThemedText accessibilityRole="alert" type="small" themeColor="error">{actionError}</ThemedText>}
          <Button label={saving ? 'Removing…' : 'Remove'} disabled={saving} onPress={() => void confirmDelete()} />
        </Dialog>
      )}
    </View>
  );
}
