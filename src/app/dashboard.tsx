import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader, DashboardDialog, type Panel } from '@/components/app-header';
import {
  ActivityList,
  ActivityRow,
  ModuleCard,
  SectionHeading,
  SummaryCard,
} from '@/components/dashboard/cards';
import { useReminders } from '@/components/reminders/store';
import { ThemedText } from '@/components/themed-text';
import { activities, modules, summaries } from '@/constants/dashboard';
import { Spacing, Typography } from '@/constants/theme';
import { useAppearance, useTheme } from '@/hooks/use-theme';

export default function DashboardScreen() {
  const theme = useTheme();
  const { scheme } = useAppearance();
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);
  const query = search.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(query);
  const { items } = useReminders();
  const upcoming = items.filter((item) => !item.completed).length;
  const totals = summaries
    .map((item) => (item.label === 'Reminders' ? { ...item, value: String(upcoming) } : item))
    .filter(({ label, value }) => matches(label + ' ' + value));
  const shortcuts = modules.filter(({ label }) => matches(label));
  const recent = activities.filter(({ label, time }) => matches(label + ' ' + time));

  function show(panel: Panel) {
    Keyboard.dismiss();
    setPanel(panel);
  }

  function openModule(name: (typeof modules)[number]['label'] | 'Reminders') {
    if (name === 'Documents' || name === 'Reminders') {
      Keyboard.dismiss();
      router.push(name === 'Documents' ? '/documents' : '/reminders');
      return;
    }
    show({ title: name, message: 'This module is not available in the demo yet.' });
  }

  function close() {
    setPanel(null);
  }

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
            <Image source={require('@/assets/images/dashboard/avatar.png')} style={styles.avatar} />
            <View style={styles.fill}>
              <ThemedText accessibilityRole="header" style={Typography.heading}>Good Morning, Arjun</ThemedText>
              <ThemedText themeColor="textSecondary" style={Typography.caption}>Here’s your life at a glance.</ThemedText>
            </View>
          </View>

          <View style={[styles.search, { borderColor: theme.inputBorder, backgroundColor: theme.input }]}>
            <Image source={require('@/assets/images/dashboard/search.png')} tintColor={theme.icon} style={styles.searchIcon} />
            <TextInput
              accessibilityLabel="Search Elivo"
              placeholder="Search Elivo (documents, notes, expenses...)"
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
              <Pressable accessibilityLabel="Clear search" accessibilityRole="button" onPress={() => setSearch('')} hitSlop={10}>
                <ThemedText style={Typography.heading}>×</ThemedText>
              </Pressable>
            )}
          </View>

          {!!totals.length && (
            <View style={styles.row}>
              {totals.map((item) => (
                <SummaryCard
                  key={item.label}
                  {...item}
                  onPress={() =>
                    item.label === 'Documents' || item.label === 'Reminders'
                      ? openModule(item.label)
                      : show({ title: item.label, message: item.value })
                  }
                />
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
              <SectionHeading title="Recent Activity" action="See All" onPress={() => show({ title: 'All Activity' })} />
              <ActivityList>
                {recent.map((item, index) => (
                  <ActivityRow
                    key={item.label}
                    {...item}
                    first={index === 0}
                    onPress={() => show({ title: item.label, message: item.time })}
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

      <DashboardDialog panel={panel} close={close} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { alignItems: 'center', paddingHorizontal: 12, paddingBottom: Spacing.four },
  page: { width: '100%', maxWidth: 560 },
  greeting: { flexDirection: 'row', alignItems: 'center', marginVertical: 12, gap: 12, paddingLeft: 4 },
  leaves: { position: 'absolute', right: -12, bottom: -30, width: 76, height: 76 },
  avatar: { width: 66, height: 66 },
  search: {
    borderWidth: 1, borderRadius: 18, flexDirection: 'row', alignItems: 'center',
    gap: 8, paddingHorizontal: 12, marginBottom: 12,
  },
  searchIcon: { width: 18, height: 18 },
  input: { flex: 1, minWidth: 0, minHeight: 38, paddingVertical: 8, paddingHorizontal: 0 },
  row: { flexDirection: 'row', gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginTop: 16, marginBottom: -4 },
  cell: { width: '25%', padding: Spacing.one },
  recent: { marginTop: 12 },
});
