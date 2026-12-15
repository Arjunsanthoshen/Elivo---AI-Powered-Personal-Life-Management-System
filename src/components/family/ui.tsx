import { Image } from 'expo-image';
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
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { formatFamilyDate, initials, type FamilyMember, type FamilyReminder } from './data';

export function FamilyScreen({ children, back = false }: PropsWithChildren<{ back?: boolean }>) {
  const theme = useTheme();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <AppHeader back={back} />
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function FamilyHero({ title, subtitle, icon = '👨‍👩‍👧‍👦' }: { title: string; subtitle: string; icon?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.hero}>
      <View style={styles.heroArt}>
        <Image source={require('@/assets/images/dashboard/leaves.png')} contentFit="contain" style={[styles.leaf, styles.leftLeaf]} />
        <View style={[styles.heroIcon, { backgroundColor: theme.tile }]}>
          <Image source={require('@/assets/images/dashboard/family.png')} contentFit="contain" style={styles.familyIcon} />
          <ThemedText style={styles.heroEmoji}>{icon}</ThemedText>
        </View>
        <Image source={require('@/assets/images/dashboard/leaves.png')} contentFit="contain" style={[styles.leaf, styles.rightLeaf]} />
      </View>
      <ThemedText accessibilityRole="header" style={[Typography.heading, styles.heroTitle]}>{title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.heroSubtitle}>{subtitle}</ThemedText>
    </View>
  );
}

export function MemberAvatar({ member, size = 56 }: { member: FamilyMember; size?: number }) {
  const theme = useTheme();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.tile }]}>
      <ThemedText themeColor="accent" style={{ fontSize: size * 0.31, fontWeight: '700' }}>{initials(member.name)}</ThemedText>
    </View>
  );
}

export function MemberCard({ member, onPress }: { member: FamilyMember; onPress: () => void }) {
  const theme = useTheme();
  const card = useCardStyle();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [card, styles.memberCard, pressed && styles.pressed]}>
      <MemberAvatar member={member} />
      <View style={styles.memberCopy}>
        <ThemedText style={styles.memberName}>{member.name}</ThemedText>
        <View style={[styles.relationshipBadge, { backgroundColor: theme.tile }]}>
          <ThemedText themeColor="accent" style={styles.relationshipText}>{member.relationship}</ThemedText>
        </View>
      </View>
      <ThemedText themeColor="accent" style={styles.chevron}>›</ThemedText>
    </Pressable>
  );
}

export function ProfileHeading({ member, age }: { member: FamilyMember; age: number | null }) {
  const theme = useTheme();
  return (
    <View style={styles.profileHeading}>
      <View style={[styles.profileAvatarRing, { backgroundColor: theme.tile }]}><MemberAvatar member={member} size={92} /></View>
      <ThemedText accessibilityRole="header" style={[Typography.heading, styles.profileName]}>{member.name}</ThemedText>
      <View style={[styles.relationshipBadge, { backgroundColor: theme.tile }]}><ThemedText themeColor="accent" style={styles.relationshipText}>{member.relationship}</ThemedText></View>
      {member.birthday && <ThemedText themeColor="textSecondary" style={Typography.caption}>Birthday · {formatFamilyDate(member.birthday)}</ThemedText>}
      {age !== null && <ThemedText themeColor="textSecondary" style={Typography.caption}>{age} years old</ThemedText>}
    </View>
  );
}

export function FamilyInfoCard({ icon, title, subtitle, onPress }: { icon: string; title: string; subtitle: string; onPress: () => void }) {
  const theme = useTheme();
  const card = useCardStyle();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [card, styles.infoCard, pressed && styles.pressed]}>
      <View style={[styles.infoIcon, { backgroundColor: theme.tile }]}><ThemedText themeColor="accent" style={styles.infoEmoji}>{icon}</ThemedText></View>
      <View style={styles.infoCopy}>
        <ThemedText style={styles.infoTitle}>{title}</ThemedText>
        <ThemedText themeColor="textSecondary" style={Typography.caption}>{subtitle}</ThemedText>
      </View>
      <ThemedText themeColor="accent" style={styles.chevron}>›</ThemedText>
    </Pressable>
  );
}

export function FamilyReminderCard({ reminder, onPress }: { reminder: FamilyReminder; onPress: () => void }) {
  const theme = useTheme();
  const card = useCardStyle();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [card, styles.reminderCard, pressed && styles.pressed]}>
      <View style={[styles.infoIcon, { backgroundColor: theme.tile }]}><ThemedText themeColor="accent" style={styles.infoEmoji}>{reminder.icon}</ThemedText></View>
      <View style={styles.infoCopy}>
        <ThemedText style={styles.infoTitle}>{reminder.title}</ThemedText>
        <ThemedText themeColor="textSecondary" style={Typography.caption}>{reminder.date}</ThemedText>
      </View>
      <ThemedText themeColor="accent" style={styles.chevron}>›</ThemedText>
    </Pressable>
  );
}

export function FamilyTextField({ label, icon, value, onChangeText, placeholder, error }: {
  label: string; icon: string; value: string; onChangeText: (value: string) => void; placeholder: string; error?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.fieldGroup}>
      <ThemedText style={styles.fieldLabel}>{label}</ThemedText>
      <View style={[styles.field, { borderColor: error ? theme.error : theme.inputBorder, backgroundColor: theme.input }]}>
        <ThemedText themeColor="accent" style={styles.fieldIcon}>{icon}</ThemedText>
        <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={theme.placeholder} selectionColor={theme.accent} style={[Typography.body, styles.fieldInput, { color: theme.text }]} />
      </View>
      {!!error && <ThemedText accessibilityRole="alert" themeColor="error" style={Typography.caption}>{error}</ThemedText>}
    </View>
  );
}

export function ChoiceModal({ visible, title, options, selected, onSelect, onClose }: {
  visible: boolean; title: string; options: string[]; selected?: string; onSelect: (value: string) => void; onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={[styles.scrim, { backgroundColor: theme.scrim }]}>
        <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
          <ThemedText accessibilityRole="header" style={Typography.heading}>{title}</ThemedText>
          <ScrollView style={{ maxHeight: 380 }}>
            {options.map((option) => (
              <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: selected === option }} onPress={() => onSelect(option)} style={[styles.choiceRow, { borderColor: theme.divider }]}>
                <ThemedText style={{ flex: 1 }}>{option}</ThemedText>
                {selected === option && <ThemedText themeColor="accent" style={styles.choiceMark}>✓</ThemedText>}
              </Pressable>
            ))}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.modalClose}><ThemedText themeColor="accent">Cancel</ThemedText></Pressable>
        </View>
      </View>
    </Modal>
  );
}

export function CalendarModal({ visible, value, onSelect, onClose, allowClear = false }: {
  visible: boolean; value?: string; onSelect: (value: string) => void; onClose: () => void; allowClear?: boolean;
}) {
  const theme = useTheme();
  const [month, setMonth] = useState(() => {
    const selected = value ? new Date(`${value}T12:00:00`) : new Date();
    return new Date(selected.getFullYear(), selected.getMonth(), 1);
  });
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const count = new Date(year, monthIndex + 1, 0).getDate();
  const offset = new Date(year, monthIndex, 1).getDay();
  const selectedDay = value ? new Date(`${value}T12:00:00`).getDate() : -1;
  const cells = [...Array(offset).fill(0), ...Array.from({ length: count }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(0);
  function changeMonth(amount: number) { setMonth(new Date(year, monthIndex + amount, 1)); }
  function choose(day: number) {
    onSelect(`${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={[styles.scrim, { backgroundColor: theme.scrim }]}>
        <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
          <ThemedText accessibilityRole="header" style={Typography.heading}>Select date</ThemedText>
          <View style={styles.monthHeader}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => changeMonth(-1)} style={styles.monthButton}><ThemedText style={styles.monthArrow}>‹</ThemedText></Pressable>
            <ThemedText style={styles.monthTitle}>{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</ThemedText>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => changeMonth(1)} style={styles.monthButton}><ThemedText style={styles.monthArrow}>›</ThemedText></Pressable>
          </View>
          <View style={styles.calendarGrid}>
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <ThemedText key={`${day}-${index}`} themeColor="textSecondary" style={styles.weekday}>{day}</ThemedText>)}
            {cells.map((day, index) => day ? (
              <Pressable key={`${year}-${monthIndex}-${day}`} accessibilityRole="button" accessibilityLabel={`${day} ${month.toLocaleDateString('en-IN', { month: 'long' })} ${year}`} accessibilityState={{ selected: selectedDay === day && value?.slice(0, 7) === `${year}-${String(monthIndex + 1).padStart(2, '0')}` }} onPress={() => choose(day)} style={[styles.dayCell, selectedDay === day && value?.slice(0, 7) === `${year}-${String(monthIndex + 1).padStart(2, '0')}` && { backgroundColor: theme.accent }]}>
                <ThemedText themeColor={selectedDay === day && value?.slice(0, 7) === `${year}-${String(monthIndex + 1).padStart(2, '0')}` ? 'onButton' : 'text'}>{day}</ThemedText>
              </Pressable>
            ) : <View key={`blank-${index}`} style={styles.dayCell} />)}
          </View>
          {allowClear && !!value && <Pressable accessibilityRole="button" onPress={() => onSelect('')} style={styles.modalClose}><ThemedText themeColor="accent">Clear date</ThemedText></Pressable>}
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.modalClose}><ThemedText themeColor="accent">Cancel</ThemedText></Pressable>
        </View>
      </View>
    </Modal>
  );
}

export function FamilyCard({ children }: PropsWithChildren) {
  const card = useCardStyle();
  return <View style={[card, styles.familyCard]}>{children}</View>;
}

export function FamilyDateRow({ title, date, onPress }: { title: string; date: string; onPress?: () => void }) {
  const theme = useTheme();
  const contents = (
    <>
      <View style={[styles.dateIcon, { backgroundColor: theme.tile }]}><ThemedText themeColor="accent">▦</ThemedText></View>
      <View style={styles.infoCopy}><ThemedText style={styles.infoTitle}>{title}</ThemedText><ThemedText themeColor="textSecondary" style={Typography.caption}>{formatFamilyDate(date)}</ThemedText></View>
      {!!onPress && <ThemedText themeColor="accent" style={styles.chevron}>›</ThemedText>}
    </>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={styles.dateRow}>{contents}</Pressable> : <View style={styles.dateRow}>{contents}</View>;
}

export function SimpleDetailModal({ visible, title, detail, onClose }: { visible: boolean; title: string; detail: string; onClose: () => void }) {
  const theme = useTheme();
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={[styles.scrim, { backgroundColor: theme.scrim }]}>
        <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
          <ThemedText accessibilityRole="header" style={Typography.heading}>{title}</ThemedText>
          <ThemedText themeColor="textSecondary">{detail}</ThemedText>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.modalClose}><ThemedText themeColor="accent">Done</ThemedText></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  content: { flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.four, gap: Spacing.three },
  hero: { alignItems: 'center', gap: Spacing.one },
  heroArt: { height: 96, width: 190, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  heroIcon: { width: 78, height: 78, borderRadius: 26, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  familyIcon: { position: 'absolute', width: 54, height: 54, opacity: 0.25 },
  heroEmoji: { fontSize: 36 },
  leaf: { position: 'absolute', width: 38, height: 48, opacity: 0.8 },
  leftLeaf: { left: 0, transform: [{ rotate: '-25deg' }] },
  rightLeaf: { right: 0, transform: [{ rotate: '25deg' }, { scaleX: -1 }] },
  heroTitle: { textAlign: 'center' },
  heroSubtitle: { ...Typography.caption, textAlign: 'center', maxWidth: 340 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  memberCard: { minHeight: 86, borderRadius: Controls.radius + 2, padding: Spacing.two, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  memberCopy: { flex: 1, minWidth: 0, gap: 6 },
  memberName: { ...Typography.body, fontWeight: '700' },
  relationshipBadge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  relationshipText: { ...Typography.compact, fontWeight: '600' },
  chevron: { fontSize: 28, lineHeight: 32, paddingHorizontal: 3 },
  profileHeading: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one },
  profileAvatarRing: { padding: 5, borderRadius: 60 },
  profileName: { textAlign: 'center' },
  infoCard: { minHeight: 80, borderRadius: Controls.radius + 2, paddingHorizontal: Spacing.two, paddingVertical: Spacing.two, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  infoIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  infoEmoji: { fontSize: 23 },
  infoCopy: { flex: 1, minWidth: 0, gap: 3 },
  infoTitle: { ...Typography.body, fontWeight: '700' },
  reminderCard: { minHeight: 76, borderRadius: Controls.radius + 2, paddingHorizontal: Spacing.two, paddingVertical: Spacing.two, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  pressed: { opacity: 0.7 },
  fieldGroup: { gap: Spacing.one },
  fieldLabel: { ...Typography.caption, fontWeight: '600' },
  field: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderWidth: 1, borderRadius: Controls.radius, paddingHorizontal: Spacing.three },
  fieldIcon: { fontSize: 20 },
  fieldInput: { flex: 1, minWidth: 0, paddingVertical: 10 },
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.three },
  modalCard: { width: '100%', maxWidth: 420, borderRadius: Controls.radius + 4, padding: Spacing.four, gap: Spacing.three },
  choiceRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  choiceMark: { fontSize: 20, fontWeight: '700' },
  modalClose: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthButton: { width: 44, height: 42, alignItems: 'center', justifyContent: 'center' },
  monthArrow: { fontSize: 28 },
  monthTitle: { ...Typography.body, fontWeight: '700' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: '14.2857%', height: 34, textAlign: 'center', textAlignVertical: 'center', fontWeight: '600' },
  dayCell: { width: '14.2857%', aspectRatio: 1, maxHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  familyCard: { borderRadius: Controls.radius + 2, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, gap: Spacing.two },
  dateRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#E3EDF3' },
  dateIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
