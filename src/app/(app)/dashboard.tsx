import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState, type ComponentProps } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import {
  ActivityList,
  ActivityRow,
  ModuleCard,
  SectionHeading,
  SummaryCard,
} from '@/components/dashboard/cards';
import { useReminders } from '@/components/reminders/store';
import { ThemedText } from '@/components/themed-text';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { useProfile } from '@/components/profile/provider';
import { usePreferences } from '@/components/dashboard/preferences';
import { useVault } from '@/components/documents/vault';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { formatDate } from '@/components/reminders/data';
import { openFile } from '@/components/reminders/ui';
import { avatars, calendar, documents, finance, goals, modules } from '@/constants/dashboard';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useAppearance, useTheme } from '@/hooks/use-theme';

type ActivityItem = Omit<ComponentProps<typeof ActivityRow>, 'first'> & { key: string };

export default function DashboardScreen() {
  const theme = useTheme();
  const { scheme } = useAppearance();
  const [search, setSearch] = useState('');

  const { prefs } = usePreferences();
  const { profile } = useProfile();
  const name = profile.data?.name || 'Elivo';
  const { enabled } = prefs;
  const { files, loading: vaultLoading, error: vaultError } = useVault();
  const { items, deadlines } = useReminders();
  const [notice, setNotice] = useState('');
  const [activityOpen, setActivityOpen] = useState(false);
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const timer = setInterval(() => setHour(new Date().getHours()), 30000);
    return () => clearInterval(timer);
  }, []);
  const greeting = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  const query = search.trim().toLowerCase();
  const matches = (...text: string[]) => {
    const haystack = text.join(' ').toLowerCase();
    return (
      haystack.includes(query) ||
      (/^\d+$/.test(query) && haystack.replaceAll(',', '').includes(query))
    );
  };
  const totals = [
    ...(enabled.Documents
      ? [{ label: 'Documents', value: vaultLoading || vaultError ? '—' : String(files.length), icon: documents }]
      : []),
    {
      label: 'Reminders',
      value: String(items.filter((item) => !item.completed).length),
      icon: calendar,
    },
    ...(enabled.Finance ? [{ label: 'Expenses', value: '₹12,450', icon: finance }] : []),
  ].filter((item) => matches(item.label, item.value));
  const shortcuts = [
    ...modules.filter((item) => item.label !== 'Documents' && enabled[item.label]),
    goals,
  ].filter((item) => matches(item.label));
  function openModule(name: string) {
    Keyboard.dismiss();
    if (name === 'Documents') router.push('/documents');
    else if (name === 'Finance' || name === 'Expenses') router.push('/finance');
    else if (name === 'Health') router.push('/health');
    else if (name === 'Food & Calories') router.push('/food');
    else if (name === 'Autofill') router.push('/autofill');
    else if (name === 'Journal') router.push('/journal');
    else if (name === 'Reminders') router.push('/reminders');
    else if (name === 'Family') router.push('/family');
    else if (name === 'Goals') router.push('/goals');
    else if (name === 'Lifestyle Guidance') router.push('/lifestyle');
    else if (name === 'Resume') router.push('./resume-setup');
    else setNotice(name);
  }
  function openReminder(id: string) {
    Keyboard.dismiss();
    router.push({ pathname: '/reminders/details', params: { id } });
  }
  const fileRows = enabled.Documents
    ? files
        .filter((file) =>
          matches(
            file.name,
            file.category,
            file.mime_type,
            file.processing_status,
          ),
        )
        .map((file) => ({
          key: 'file-' + file.id,
          label: query ? file.name : 'Added “' + file.name + '”',
          time: query
            ? file.category + ' • ' + file.size
            : new Date(file.uploaded_at).toLocaleDateString(),
          icon: documents,
          leading: <FileTypeIcon mimeType={file.mime_type} name={file.name} storagePath={file.storage_path} size={44} />,
          onPress: () => openFile(file.id),
        }))
    : [];
  const reminders = [...items, ...deadlines.filter((d) => !items.some((item) => item.id === d.id))];
  const reminderRows = reminders
    .filter((item) =>
      matches(
        item.title,
        item.notes,
        formatDate(item.due),
        item.completed ? 'Completed' : 'Reminder',
      ),
    )
    .map((item) => ({
      key: 'reminder-' + item.id,
      label: 'Reminder: ' + item.title,
      time: (item.completed ? 'Completed • ' : 'Due ') + formatDate(item.due),
      icon: calendar,
      onPress: () => openReminder(item.id),
    }));
  const expense =
    enabled.Finance && matches('Recorded expense ₹1,200 Today, 8:15 AM')
      ? [
          {
            key: 'expense',
            label: 'Recorded expense: ₹1,200',
            time: 'Today, 8:15 AM',
            icon: require('@/assets/images/dashboard/rupee.png'),
            onPress: () => openModule('Expense details • ₹1,200'),
          },
        ]
      : [];
  const activity: ActivityItem[] = query
    ? [...fileRows, ...reminderRows, ...expense]
    : [
        ...fileRows.slice(0, 1),
        ...expense,
        ...reminderRows.slice(0, 1),
        ...fileRows.slice(1),
        ...reminderRows.slice(1),
      ];
  const recent = query ? activity : activity.slice(0, 2);
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        <View style={styles.page}>
          <AppHeader />

          <View style={styles.greeting}>
            <Image source={require('@/assets/images/dashboard/leaves.png')} style={styles.leaves} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="My Account"
              onPress={() => router.push('/account')}>
              <Image
                source={avatars[prefs.avatar]}
                style={[styles.avatar, { borderRadius: 33, backgroundColor: theme.tile }]}
              />
            </Pressable>
            <View style={styles.fill}>
              <ThemedText accessibilityRole="header" style={Typography.heading}>
                Good {greeting}, {name.split(/\s+/)[0]}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={Typography.caption}>
                Here’s your life at a glance.
              </ThemedText>
            </View>
          </View>

          <View
            style={[
              styles.search,
              { borderColor: theme.inputBorder, backgroundColor: theme.input },
            ]}>
            <Image
              source={require('@/assets/images/dashboard/search.png')}
              tintColor={theme.icon}
              style={styles.searchIcon}
            />
            <TextInput
              accessibilityLabel="Search Elivo"
              placeholder="Search documents, reminders, expenses…"
              placeholderTextColor={theme.placeholder}
              selectionColor={theme.accent}
              keyboardAppearance={scheme}
              style={[Typography.compact, styles.input, { color: theme.text }]}
              returnKeyType="search"
              value={search}
              autoCorrect={false}
              onChangeText={setSearch}
            />
            {!!search && (
              <Pressable
                accessibilityLabel="Clear search"
                accessibilityRole="button"
                onPress={() => setSearch('')}
                hitSlop={10}>
                <ThemedText style={Typography.heading}>×</ThemedText>
              </Pressable>
            )}
          </View>

          {!!totals.length && (
            <View style={styles.row}>
              {totals.map((item) => (
                <SummaryCard key={item.label} {...item} onPress={() => openModule(item.label)} />
              ))}
            </View>
          )}
          {!!shortcuts.length && (
            <View style={styles.grid}>
              {shortcuts.map((item) => (
                <View key={item.label} style={styles.cell}>
                  <ModuleCard {...item} onPress={() => openModule(item.label)} />
                </View>
              ))}
            </View>
          )}
          {!!recent.length && (
            <View style={styles.recent}>
              {query ? (
                <ThemedText style={[Typography.button, { marginBottom: 8 }]}>
                  Search Results
                </ThemedText>
              ) : activity.length > 2 ? (
                <SectionHeading
                  title="Recent Activity"
                  action="See All"
                  onPress={() => setActivityOpen(true)}
                />
              ) : (
                <ThemedText accessibilityRole="header" style={[Typography.button, { marginBottom: 8 }]}>
                  Recent Activity
                </ThemedText>
              )}
              <ActivityList>
                {recent.map((item, index) => (
                  <ActivityRow
                    key={item.key}
                    label={item.label}
                    icon={item.icon}
                    leading={item.leading}
                    time={item.time}
                    first={index === 0}
                    onPress={item.onPress}
                  />
                ))}
              </ActivityList>
            </View>
          )}
          {!recent.length && !totals.length && !shortcuts.length && (
            <ThemedText accessibilityLiveRegion="polite">No results found.</ThemedText>
          )}
        </View>
      </ScrollView>

      {activityOpen && (
        <Modal
          transparent
          visible
          animationType="fade"
          onRequestClose={() => setActivityOpen(false)}>
          <SafeAreaView style={[styles.modalOverlay, { backgroundColor: theme.scrim }]}>
            <Pressable
              accessibilityLabel="Dismiss recent activity"
              style={StyleSheet.absoluteFill}
              onPress={() => setActivityOpen(false)}
            />
            <View
              accessibilityViewIsModal
              style={[
                styles.modalCard,
                { backgroundColor: theme.card, borderColor: theme.divider },
              ]}>
              <View style={[styles.modalHeader, { borderBottomColor: theme.divider }]}>
                <ThemedText accessibilityRole="header" style={[Typography.heading, styles.fill]}>
                  Recent Activity
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close recent activity"
                  hitSlop={8}
                  onPress={() => setActivityOpen(false)}
                  style={({ pressed }) => [styles.modalClose, pressed && { opacity: 0.6 }]}>
                  <Glyph ios="xmark" icon="close" size={20} color={theme.textSecondary} />
                </Pressable>
              </View>
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalBody}
                showsVerticalScrollIndicator>
                {activity.map((item, index) => (
                  <ActivityRow
                    key={item.key}
                    label={item.label}
                    icon={item.icon}
                    leading={item.leading}
                    time={item.time}
                    first={index === 0}
                    onPress={() => {
                      setActivityOpen(false);
                      item.onPress();
                    }}
                  />
                ))}
              </ScrollView>
            </View>
          </SafeAreaView>
        </Modal>
      )}

      {!!notice && (
        <Dialog title="Coming Soon" close={() => setNotice('')}>
          <ThemedText>{notice} is not available in this demo yet.</ThemedText>
        </Dialog>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 12, paddingBottom: Spacing.three },
  page: { width: '100%', maxWidth: 560 },
  greeting: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 14,
    gap: 12,
    paddingLeft: 4,
  },
  leaves: { position: 'absolute', right: -12, bottom: -30, width: 76, height: 76 },
  avatar: { width: 66, height: 66 },
  search: {
    borderWidth: 1,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    marginBottom: 18,
  },
  searchIcon: { width: 18, height: 18 },
  input: { flex: 1, minWidth: 0, minHeight: 38, paddingVertical: 8, paddingHorizontal: 0 },
  row: { flexDirection: 'row', gap: Spacing.two },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
    marginTop: 12,
    marginBottom: -4,
  },
  cell: { width: '25%', padding: Spacing.one },
  recent: { marginTop: 20 },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: Controls.maxWidth,
    maxHeight: '80%',
    borderRadius: Controls.radius,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 18,
    paddingRight: 8,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalClose: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScroll: { flexGrow: 0 },
  modalBody: { paddingHorizontal: 6, paddingBottom: 8 },
});
