import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSession } from '@/auth/session';
import { Button } from '@/components/button';
import {
  ActivityList,
  ActivityRow,
  ModuleCard,
  SectionHeading,
  SummaryCard,
} from '@/components/dashboard/cards';
import { ThemedText } from '@/components/themed-text';
import { activities, modules, reminder, summaries } from '@/constants/dashboard';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useAppearance, useTheme } from '@/hooks/use-theme';

type Panel = { title: string; message?: string; menu?: boolean };

export default function DashboardScreen() {
  const theme = useTheme();
  const { scheme } = useAppearance();
  const { signOut } = useSession();
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [unread, setUnread] = useState(true);
  const query = search.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(query);
  const totals = summaries.filter(({ label, value }) => matches(label + ' ' + value));
  const shortcuts = modules.filter(({ label }) => matches(label));
  const recent = activities.filter(({ label, time }) => matches(label + ' ' + time));

  function show(panel: Panel) {
    Keyboard.dismiss();
    setPanel(panel);
  }

  function openModule(name: (typeof modules)[number]['label']) {
    if (name === 'Resume') {
      router.push('./resume-setup');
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
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Menu"
              style={styles.action}
              onPress={() => show({ title: 'Menu', menu: true })}>
              <Image source={require('@/assets/images/dashboard/menu.png')} tintColor={theme.icon} style={styles.icon} />
            </Pressable>
            <View style={styles.brand}>
              <Image source={require('@/assets/images/elivo.png')} style={styles.mark} />
              <ThemedText style={Typography.wordmark}>Elivo</ThemedText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={unread ? 'Notifications, 1 unread' : 'Notifications'}
              style={styles.action}
              onPress={() => {
                setUnread(false);
                show({ title: 'Notifications', message: reminder.label + '\n' + reminder.time });
              }}>
              <Image source={require('@/assets/images/dashboard/bell.png')} tintColor={theme.icon} style={styles.icon} />
              {unread && <View style={[styles.dot, { backgroundColor: theme.unread, borderColor: theme.background }]} />}
            </Pressable>
          </View>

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
                <SummaryCard key={item.label} {...item} onPress={() => show({ title: item.label, message: item.value })} />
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

      <Modal transparent visible={!!panel} animationType="fade" onRequestClose={close}>
        <View style={[styles.overlay, { backgroundColor: theme.scrim }]}>
          <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={close} />
          <View style={[styles.dialog, { backgroundColor: theme.card }]}>
            <ScrollView contentContainerStyle={styles.dialogContent}>
              <ThemedText accessibilityRole="header" style={Typography.heading}>{panel?.title}</ThemedText>
              {panel?.menu ? (
                <>
                  <Button
                    label="Settings"
                    onPress={() => {
                      close();
                      router.push('/settings');
                    }}
                  />
                  <Button label="Log Out" variant="outline" onPress={signOut} />
                </>
              ) : panel?.message ? (
                <ThemedText>{panel.message}</ThemedText>
              ) : (
                activities.map(({ label, time }) => (
                  <View key={label}>
                    <ThemedText type="smallBold">{label}</ThemedText>
                    <ThemedText themeColor="textSecondary" style={Typography.caption}>{time}</ThemedText>
                  </View>
                ))
              )}
              <Button label="Close" onPress={close} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { alignItems: 'center', paddingHorizontal: 12, paddingBottom: Spacing.four },
  page: { width: '100%', maxWidth: 560 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: -6 },
  action: { height: 48, width: 48, justifyContent: 'center', alignItems: 'center' },
  icon: { width: 22, height: 22 },
  dot: { position: 'absolute', top: 9, right: 8, width: 10, height: 10, borderWidth: 1, borderRadius: 5 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mark: { width: 34, height: 34 },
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
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: Controls.maxWidth, maxHeight: '90%', borderRadius: Controls.radius },
  dialogContent: { padding: Spacing.four, gap: Spacing.three },
});
