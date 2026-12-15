import { router } from 'expo-router';
import { useState, type PropsWithChildren } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { formatGoalDate, formatMoney, type SavingsGoal } from './data';

export function GoalScreen({ back = false, children, bottomNav = false }: PropsWithChildren<{ back?: boolean; bottomNav?: boolean }>) {
  const theme = useTheme();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <AppHeader back={back} />
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {children}
        </ScrollView>
        {bottomNav && <GoalsBottomNav />}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function GoalHero({ title, subtitle, icon = '🎯' }: { title: string; subtitle: string; icon?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.hero}>
      <View style={[styles.heroIcon, { backgroundColor: theme.tile }]}>
        <ThemedText style={styles.heroEmoji}>{icon}</ThemedText>
      </View>
      <ThemedText accessibilityRole="header" style={[Typography.heading, styles.heroTitle]}>{title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.heroSubtitle}>{subtitle}</ThemedText>
    </View>
  );
}

export function GoalProgress({ saved, target }: { saved: number; target: number }) {
  const theme = useTheme();
  const percent = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }} accessibilityLabel={`${percent}% saved`} style={[styles.track, { backgroundColor: theme.divider }]}>
      <View style={[styles.progress, { width: `${percent}%`, backgroundColor: theme.accent }]} />
    </View>
  );
}

export function GoalCard({ goal, onPress }: { goal: SavingsGoal; onPress: () => void }) {
  const theme = useTheme();
  const card = useCardStyle();
  const percent = goal.target > 0 ? Math.min(100, Math.round((goal.saved / goal.target) * 100)) : 0;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [card, styles.goalCard, pressed && styles.pressed]}>
      <View style={styles.goalTop}>
        <View style={[styles.goalIcon, { backgroundColor: theme.tile }]}><ThemedText style={styles.goalEmoji}>{goal.icon}</ThemedText></View>
        <View style={styles.goalNameWrap}>
          <ThemedText style={styles.goalName}>{goal.name}</ThemedText>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>{formatMoney(goal.saved)} of {formatMoney(goal.target)}</ThemedText>
        </View>
        <View style={[styles.percentBadge, { backgroundColor: theme.tile }]}><ThemedText themeColor="accent" style={styles.percentText}>{percent}%</ThemedText></View>
      </View>
      <GoalProgress saved={goal.saved} target={goal.target} />
    </Pressable>
  );
}

export function GoalField({ label, icon, value, onChangeText, placeholder, keyboardType = 'default', error, maxLength }: {
  label: string; icon: string; value: string; onChangeText: (value: string) => void;
  placeholder: string; keyboardType?: 'default' | 'numeric' | 'decimal-pad'; error?: string; maxLength?: number;
}) {
  const theme = useTheme();
  return (
    <View style={styles.fieldGroup}>
      <ThemedText style={styles.fieldLabel}>{label}</ThemedText>
      <View style={[styles.field, { borderColor: error ? theme.error : theme.inputBorder, backgroundColor: theme.input }]}>
        <ThemedText style={styles.fieldIcon}>{icon}</ThemedText>
        <TextInput
          accessibilityLabel={label}
          placeholder={placeholder}
          placeholderTextColor={theme.placeholder}
          selectionColor={theme.accent}
          keyboardType={keyboardType}
          value={value}
          onChangeText={onChangeText}
          maxLength={maxLength}
          style={[Typography.body, styles.fieldInput, { color: theme.text }]}
        />
      </View>
      {!!error && <ThemedText accessibilityRole="alert" themeColor="error" style={Typography.caption}>{error}</ThemedText>}
    </View>
  );
}

export function GoalSection({ children }: PropsWithChildren) {
  const card = useCardStyle();
  return <View style={[card, styles.section]}>{children}</View>;
}

export function GoalInfoRow({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <View style={styles.infoColumn}>
      <ThemedText style={styles.infoIcon}>{icon}</ThemedText>
      <ThemedText style={styles.infoValue}>{value}</ThemedText>
      <ThemedText themeColor="textSecondary" style={Typography.caption}>{label}</ThemedText>
    </View>
  );
}

export function SavingsModal({ visible, onClose, onSave, remaining }: {
  visible: boolean; onClose: () => void; onSave: (amount: number) => string | null; remaining: number;
}) {
  const theme = useTheme();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  function close() { setAmount(''); setError(''); onClose(); }
  function submit() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { setError('Enter an amount greater than zero.'); return; }
    const issue = onSave(value);
    if (issue) { setError(issue); return; }
    close();
  }
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={close}>
      <View style={[styles.scrim, { backgroundColor: theme.scrim }]}>
        <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
          <ThemedText accessibilityRole="header" style={Typography.heading}>Add Savings</ThemedText>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>Up to {formatMoney(remaining)} remaining</ThemedText>
          <GoalField label="Amount" icon="₹" value={amount} onChangeText={(value) => { setAmount(value.replace(/[^\d.]/g, '')); setError(''); }} placeholder="e.g. 1,000" keyboardType="decimal-pad" error={error} />
          <Button label="Add Savings" onPress={submit} />
          <Button label="Cancel" variant="outline" onPress={close} />
        </View>
      </View>
    </Modal>
  );
}

export function ActivityModal({ goal, visible, onClose }: { goal: SavingsGoal; visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.scrim, { backgroundColor: theme.scrim }]}>
        <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.modalCard, { backgroundColor: theme.card, maxHeight: '75%' }]}>
          <ThemedText accessibilityRole="header" style={Typography.heading}>Goal Activity</ThemedText>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>Your savings history for {goal.name}.</ThemedText>
          <ScrollView>
            {goal.activity.length ? [...goal.activity].reverse().map((item) => (
              <View key={item.id} style={[styles.activityRow, { borderColor: theme.divider }]}>
                <View style={[styles.activityIcon, { backgroundColor: theme.tile }]}><ThemedText>↗</ThemedText></View>
                <View style={styles.goalNameWrap}>
                  <ThemedText style={styles.fieldLabel}>Savings added</ThemedText>
                  <ThemedText themeColor="textSecondary" style={Typography.caption}>{formatGoalDate(item.date)}</ThemedText>
                </View>
                <ThemedText themeColor="accent" style={styles.fieldLabel}>+{formatMoney(item.amount)}</ThemedText>
              </View>
            )) : <ThemedText themeColor="textSecondary">No savings activity yet. Add your first contribution to begin.</ThemedText>}
          </ScrollView>
          <Button label="Done" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function GoalsBottomNav() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [notice, setNotice] = useState(false);
  const tabs = [
    { label: 'Home', icon: '⌂', onPress: () => router.replace('/dashboard') },
    { label: 'Goals', icon: '◎', onPress: () => router.replace('/goals'), selected: true },
    { label: 'Insights', icon: '▤', onPress: () => setNotice(true) },
    { label: 'Me', icon: '●', onPress: () => router.push('/settings') },
  ];
  return (
    <>
      <View style={[styles.bottomNav, { backgroundColor: theme.card, paddingBottom: Math.max(insets.bottom, Spacing.two), borderColor: theme.divider }]}>
        {tabs.map((tab) => (
          <Pressable key={tab.label} accessibilityRole="button" accessibilityState={{ selected: !!tab.selected }} onPress={tab.onPress} style={[styles.tab, tab.selected && { backgroundColor: theme.tile }]}>
            <ThemedText themeColor={tab.selected ? 'accent' : 'textSecondary'} style={styles.tabIcon}>{tab.icon}</ThemedText>
            <ThemedText themeColor={tab.selected ? 'accent' : 'textSecondary'} style={styles.tabLabel}>{tab.label}</ThemedText>
          </Pressable>
        ))}
      </View>
      <Modal transparent visible={notice} animationType="fade" onRequestClose={() => setNotice(false)}>
        <View style={[styles.scrim, { backgroundColor: theme.scrim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setNotice(false)} />
          <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
            <ThemedText accessibilityRole="header" style={Typography.heading}>Insights</ThemedText>
            <ThemedText themeColor="textSecondary">Savings insights will be available soon.</ThemedText>
            <Button label="Close" onPress={() => setNotice(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  content: { flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.four, gap: Spacing.three },
  hero: { alignItems: 'center', paddingVertical: Spacing.two, gap: Spacing.one },
  heroIcon: { width: 76, height: 76, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.one },
  heroEmoji: { fontSize: 38 },
  heroTitle: { textAlign: 'center' },
  heroSubtitle: { ...Typography.caption, textAlign: 'center', maxWidth: 300 },
  goalCard: { borderRadius: Controls.radius + 2, padding: Spacing.three, gap: Spacing.three },
  goalTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  goalIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  goalEmoji: { fontSize: 25 },
  goalNameWrap: { flex: 1, minWidth: 0, gap: 3 },
  goalName: { ...Typography.body, fontWeight: '700' },
  percentBadge: { minWidth: 48, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 14, alignItems: 'center' },
  percentText: { ...Typography.caption, fontWeight: '700' },
  track: { height: 8, borderRadius: 8, overflow: 'hidden' },
  progress: { height: '100%', borderRadius: 8 },
  pressed: { opacity: 0.75 },
  fieldGroup: { gap: Spacing.one },
  fieldLabel: { ...Typography.caption, fontWeight: '600' },
  field: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderWidth: 1, borderRadius: Controls.radius, paddingHorizontal: Spacing.three },
  fieldIcon: { fontSize: 19, color: '#078F89' },
  fieldInput: { flex: 1, minWidth: 0, paddingVertical: 10 },
  section: { borderRadius: Controls.radius + 2, padding: Spacing.three, gap: Spacing.three },
  infoIcon: { fontSize: 19, marginBottom: 3 },
  infoColumn: { flex: 1, alignItems: 'center', gap: Spacing.one, paddingVertical: Spacing.two },
  infoValue: { ...Typography.body, fontWeight: '700', textAlign: 'center' },
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.three },
  modalCard: { width: '100%', maxWidth: 420, borderRadius: Controls.radius + 4, padding: Spacing.four, gap: Spacing.three },
  activityRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  activityIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bottomNav: { flexDirection: 'row', paddingHorizontal: Spacing.two, paddingTop: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 52, borderRadius: Controls.radius, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tabIcon: { fontSize: 19, fontWeight: '700' },
  tabLabel: { ...Typography.compact, fontWeight: '600' },
});
