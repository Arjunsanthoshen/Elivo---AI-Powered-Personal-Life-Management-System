import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import {
  buildAutofillFields,
  buildAutofillPayload,
  groupAutofillFields,
  loadAutofillPermissions,
  resolveFieldPermission,
  saveAutofillPermissions,
  type AutofillField,
} from '@/components/autofill/permissions';
import { syncNativeAutofillSnapshot } from '@/components/autofill/native';
import { Glyph } from '@/components/dashboard/controls';
import { EmptyState } from '@/components/empty-state';
import { ModuleScreen, styles } from '@/components/module-screen';
import { useProfile } from '@/components/profile/provider';
import { FieldIcon, ProfileHeading, ProfileStatus } from '@/components/profile/ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function Autofill() {
  const userId = useSession().session?.user.id ?? '';
  const {
    profile,
    education,
    singletons,
    trustedItems,
    trustedLoading,
    trustedError,
    email,
    retry,
    reload,
  } = useProfile();
  const theme = useTheme();
  const card = useCardStyle();

  const [savedPermissions, setSavedPermissions] = useState<Record<string, boolean>>({});
  const [draftPermissions, setDraftPermissions] = useState<Record<string, boolean>>({});
  const [permsLoading, setPermsLoading] = useState(true);
  const [permsError, setPermsError] = useState<string>();
  const [permsAttempt, setPermsAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ tone: 'success' | 'error'; text: string }>();
  const savingRef = useRef(false);

  useFocusEffect(useCallback(() => {
    reload();
  }, [reload]));

  useEffect(() => {
    let active = true;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      if (!userId) {
        setSavedPermissions({});
        setPermsError(undefined);
        setPermsLoading(false);
        return;
      }
      setPermsLoading(true);
      setPermsError(undefined);
      try {
        const record = await loadAutofillPermissions(AsyncStorage, userId);
        if (!active) return;
        setSavedPermissions(record.permissions);
      } catch {
        if (!active) return;
        setPermsError('Couldn’t load saved autofill preferences. Retry before making changes.');
      } finally {
        if (active) setPermsLoading(false);
      }
    })();
    return () => { active = false; };
  }, [userId, permsAttempt]);

  const fields = useMemo(
    () =>
      buildAutofillFields({
        profile: profile.data,
        email,
        singletons,
        education: education.data,
        trustedItems,
      }),
    [education.data, email, profile.data, singletons, trustedItems],
  );

  const sections = useMemo(() => groupAutofillFields(fields), [fields]);

  const effectivePermissions = useMemo(
    () => ({ ...savedPermissions, ...draftPermissions }),
    [savedPermissions, draftPermissions],
  );

  const isAllowed = (field: AutofillField) =>
    resolveFieldPermission(field, effectivePermissions);

  const hasUnsavedChanges = useMemo(
    () =>
      fields.some(
        field =>
          resolveFieldPermission(field, effectivePermissions)
          !== resolveFieldPermission(field, savedPermissions),
      ),
    [effectivePermissions, fields, savedPermissions],
  );

  const enabledCount = useMemo(
    () => fields.filter(field => resolveFieldPermission(field, effectivePermissions)).length,
    [effectivePermissions, fields],
  );

  function toggleField(field: AutofillField) {
    if (saving || permsLoading || !!permsError) return;
    setSaveNotice(undefined);
    const current = resolveFieldPermission(field, effectivePermissions);
    setDraftPermissions(previous => ({ ...previous, [field.key]: !current }));
  }

  async function savePreferences() {
    if (!userId || savingRef.current || permsLoading || !!permsError || !hasUnsavedChanges) return;
    savingRef.current = true;
    setSaving(true);
    setSaveNotice(undefined);
    // Preserve choices for fields not currently displayed so offline/empty fields never reset.
    const merged: Record<string, boolean> = { ...savedPermissions, ...draftPermissions };
    try {
      const record = await saveAutofillPermissions(AsyncStorage, userId, merged);
      setSavedPermissions(record.permissions);
      setDraftPermissions({});
      void syncNativeAutofillSnapshot(buildAutofillPayload(userId, fields, record.permissions));
      setSaveNotice({ tone: 'success', text: 'Autofill preferences saved.' });
    } catch {
      // Keep draftPermissions intact so the user does not lose unsaved changes.
      setSaveNotice({
        tone: 'error',
        text: 'Couldn’t save autofill preferences. Your changes are still here—try again.',
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const loadingAny =
    permsLoading
    || (profile.loading && !profile.data)
    || (education.loading && !education.data)
    || (trustedLoading && !trustedItems.length);
  const saveDisabled = saving || permsLoading || !!permsError || !hasUnsavedChanges || !userId;

  return (
    <ModuleScreen
      footer={
        fields.length > 0 ? (
          <Button
            label={saving ? 'Saving…' : 'Save Preferences'}
            disabled={saveDisabled}
            onPress={() => void savePreferences()}
          />
        ) : undefined
      }>
      <ProfileHeading autofill />

      {saveNotice && (
        <View
          style={[
            card,
            localStyles.notice,
            { borderColor: saveNotice.tone === 'success' ? theme.success : theme.error },
          ]}>
          <Glyph
            ios={saveNotice.tone === 'success' ? 'checkmark.circle.fill' : 'exclamationmark.circle.fill'}
            icon={saveNotice.tone === 'success' ? 'check_circle' : 'error'}
            size={20}
            color={saveNotice.tone === 'success' ? theme.success : theme.error}
          />
          <ThemedText
            type="small"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            themeColor={saveNotice.tone === 'success' ? 'success' : 'error'}
            style={{ flex: 1 }}>
            {saveNotice.text}
          </ThemedText>
        </View>
      )}

      {permsError && (
        <View style={[card, localStyles.errorCard]}>
          <ThemedText type="small" accessibilityRole="alert" themeColor="error">
            {permsError}
          </ThemedText>
          <Button
            label="Retry"
            variant="outline"
            onPress={() => setPermsAttempt(value => value + 1)}
          />
        </View>
      )}

      <ProfileStatus {...profile} retry={retry} />
      <ProfileStatus {...education} retry={retry} />
      <ProfileStatus
        loading={false}
        error={trustedError ? 'Couldn’t load Identity Documents or Additional Information. Retry when connected.' : undefined}
        retry={retry}
      />

      {loadingAny && !fields.length ? (
        <View style={[styles.center, { paddingVertical: 24 }]}>
          <ActivityIndicator color={theme.accent} accessibilityLabel="Loading autofill preferences" />
        </View>
      ) : null}

      {!loadingAny && !fields.length && !profile.error ? (
        <EmptyState
          ios="person.crop.circle"
          icon="person"
          title="No profile details yet"
          description="Add details to your Personal Profile or accept extracted document info to manage autofill permissions."
          actionLabel="Open Personal Profile"
          actionVariant="primary"
          onAction={() => router.push('/profile')}
        />
      ) : null}

      {fields.length > 0 && (
        <View style={[localStyles.summaryBar, { backgroundColor: theme.summary, borderColor: theme.divider }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Glyph ios="lock.shield" icon="security" size={18} color={theme.accent} />
            <ThemedText type="smallBold">
              {enabledCount} of {fields.length} {fields.length === 1 ? 'field' : 'fields'} allowed
            </ThemedText>
          </View>
          {hasUnsavedChanges && (
            <ThemedText style={[Typography.compact, { fontWeight: '700' }]} themeColor="warning">
              Unsaved changes
            </ThemedText>
          )}
        </View>
      )}

      {sections.map(section => {
        const sectionEnabled = section.fields.filter(isAllowed).length;
        return (
          <View key={section.key} style={localStyles.section}>
            <View style={localStyles.sectionHeader}>
              <View style={{ flex: 1, gap: 1 }}>
                <ThemedText accessibilityRole="header" style={localStyles.sectionTitle}>
                  {section.title}
                </ThemedText>
                <ThemedText style={Typography.compact} themeColor="textSecondary">
                  {section.subtitle}
                </ThemedText>
              </View>
              <ThemedText style={Typography.compact} themeColor="textSecondary">
                {sectionEnabled}/{section.fields.length}
              </ThemedText>
            </View>
            <View style={[card, { overflow: 'hidden' }]}>
              {section.fields.map((field, index) => {
                const allowed = isAllowed(field);
                const disabled = saving || permsLoading || !!permsError;
                return (
                  <View
                    key={field.key}
                    style={[
                      localStyles.fieldRow,
                      index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.divider },
                    ]}>
                    <View
                      style={[
                        localStyles.fieldContent,
                        !allowed && { opacity: 0.58 },
                      ]}>
                      <FieldIcon field={field.iconField} size={22} />
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <View style={localStyles.labelRow}>
                          <ThemedText
                            numberOfLines={2}
                            style={[
                              styles.label,
                              { flexShrink: 1 },
                              !allowed && { color: theme.textSecondary },
                            ]}>
                            {field.label}
                          </ThemedText>
                          {field.sensitive && (
                            <View
                              style={[
                                localStyles.pill,
                                { backgroundColor: allowed ? theme.tile : theme.backgroundElement },
                              ]}>
                              <ThemedText
                                style={[Typography.compact, { fontWeight: '700' }]}
                                themeColor={allowed ? 'warning' : 'textSecondary'}>
                                {allowed ? 'Auth required' : 'Sensitive'}
                              </ThemedText>
                            </View>
                          )}
                        </View>
                        <ThemedText
                          numberOfLines={2}
                          style={Typography.caption}
                          themeColor={allowed ? 'text' : 'textSecondary'}>
                          {field.displayValue}
                        </ThemedText>
                      </View>
                    </View>
                    <Pressable
                      accessibilityRole="switch"
                      accessibilityLabel={`${field.label} autofill permission`}
                      accessibilityHint={allowed ? 'Allowed for autofill. Tap to disable.' : 'Excluded from autofill. Tap to enable.'}
                      accessibilityState={{ checked: allowed, disabled }}
                      disabled={disabled}
                      hitSlop={4}
                      onPress={() => toggleField(field)}
                      style={({ pressed }) => [
                        localStyles.permissionToggle,
                        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
                      ]}>
                      <View
                        style={[
                          localStyles.checkCircle,
                          {
                            backgroundColor: allowed ? theme.button : 'transparent',
                            borderColor: allowed ? theme.button : theme.border,
                          },
                        ]}>
                        {allowed && (
                          <Glyph
                            ios="checkmark"
                            icon="check"
                            size={15}
                            color={theme.onButton}
                          />
                        )}
                      </View>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        );
      })}

      <View style={localStyles.footerInfo}>
        <Glyph ios="info.circle" icon="info" size={18} color={theme.textSecondary} />
        <ThemedText style={[Typography.compact, { flex: 1 }]} themeColor="textSecondary">
          Changing permissions never edits your Personal Profile. Preferences are saved on this device; Android system autofill will use only enabled fields in a future update.
        </ThemedText>
      </View>
    </ModuleScreen>
  );
}

const localStyles = StyleSheet.create({
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
  errorCard: {
    padding: 12,
    gap: 8,
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  section: {
    gap: 6,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    ...Typography.link,
    fontWeight: '700',
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 12,
    paddingRight: 10,
    paddingVertical: Spacing.two + 2,
    minHeight: 60,
  },
  fieldContent: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  permissionToggle: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 4,
    paddingTop: 2,
  },
});
