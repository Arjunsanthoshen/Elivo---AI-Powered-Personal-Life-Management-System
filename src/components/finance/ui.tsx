import { type ReactNode, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, type TextInputProps, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { Dialog, Glyph, Row } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

import { asDate, dateKey, dateLabel, monthStart } from './model';

export function FinanceScreen({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  const theme = useTheme();
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.page}>
          <AppHeader back />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <ThemedText accessibilityRole="header" style={styles.title}>{title}</ThemedText>
            {children}
          </ScrollView>
          {footer && <View style={styles.footer}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  const card = useCardStyle();
  return <View style={[card, styles.panel]}>{children}</View>;
}

export function Heading({ children }: { children: string }) {
  return <ThemedText accessibilityRole="header" style={styles.heading}>{children}</ThemedText>;
}

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput accessibilityLabel={label} placeholderTextColor={theme.placeholder} {...props}
        style={[styles.input, { color: theme.text, backgroundColor: theme.input, borderColor: theme.inputBorder }, style]} />
    </View>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly T[]; onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <Button label={label + ': ' + value} variant="outline" onPress={() => setOpen(true)} />
      {open && <Dialog title={label} close={() => setOpen(false)}>
        {options.map((option) => <Row key={option} title={option} detail={option === value ? 'Selected' : undefined}
          onPress={() => { onChange(option); setOpen(false); }} />)}
      </Dialog>}
    </View>
  );
}

export function MonthSelector({ month, change }: { month: Date; change: (date: Date) => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.monthBar, { borderColor: theme.divider, backgroundColor: theme.card }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous month" style={styles.nav} onPress={() => change(monthStart(month, -1))}>
        <Glyph ios="chevron.left" icon="chevron_left" size={20} />
      </Pressable>
      <ThemedText type="smallBold">{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</ThemedText>
      <Pressable accessibilityRole="button" accessibilityLabel="Next month" style={styles.nav} onPress={() => change(monthStart(month, 1))}>
        <Glyph ios="chevron.right" icon="chevron_right" size={20} />
      </Pressable>
    </View>
  );
}

export function Calendar({ month, selected, marked = [], select }: {
  month: Date; selected?: string; marked?: string[]; select: (date: string) => void;
}) {
  const theme = useTheme();
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const offset = month.getDay();
  return (
    <View style={styles.calendar}>
      {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) =>
        <View key={day} style={styles.calendarCell}><ThemedText type="small" themeColor="textSecondary">{day}</ThemedText></View>)}
      {Array.from({ length: offset + count }, (_, index) => {
        const day = index - offset + 1;
        if (day < 1) return <View key={index} style={styles.calendarCell} />;
        const key = dateKey(new Date(month.getFullYear(), month.getMonth(), day));
        const active = key === selected;
        const hasExpense = marked.includes(key);
        return (
          <Pressable key={index} accessibilityRole="button" accessibilityLabel={dateLabel(key) + (hasExpense ? ', planned expenses' : '')}
            accessibilityState={{ selected: active }} onPress={() => select(key)} style={styles.calendarCell}>
            <View style={[styles.day, active && { backgroundColor: theme.button }]}>
              <ThemedText type="smallBold" themeColor={active ? 'onButton' : 'text'}>{day}</ThemedText>
              {hasExpense && <View style={[styles.dot, { backgroundColor: active ? theme.onButton : theme.accent }]} />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function DateField({ label, value, change }: { label: string; value: string; change: (date: string) => void }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => monthStart(asDate(value)));
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <Button label={label + ': ' + dateLabel(value)} variant="outline" onPress={() => { setMonth(monthStart(asDate(value))); setOpen(true); }} />
      {open && <Dialog title={label} close={() => setOpen(false)}>
        <MonthSelector month={month} change={setMonth} />
        <Calendar month={month} selected={value} select={(date) => { change(date); setOpen(false); }} />
      </Dialog>}
    </View>
  );
}

export function StatusMessage({ text, error = false }: { text: string; error?: boolean }) {
  return <ThemedText accessibilityLiveRegion="polite" themeColor={error ? 'error' : 'textSecondary'}>{text}</ThemedText>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 16 },
  content: { gap: 14, paddingBottom: 20 },
  footer: { paddingVertical: 8 },
  title: { fontSize: 27, lineHeight: 34, fontWeight: '800', marginTop: 8 },
  heading: { fontSize: 18, lineHeight: 25, fontWeight: '700' },
  panel: { padding: 14, gap: 12 },
  field: { gap: 5 },
  input: { borderWidth: 1, borderRadius: 14, minHeight: 48, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  monthBar: { borderWidth: 1, borderRadius: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nav: { minWidth: 44, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  calendar: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarCell: { width: '14.285%', minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  day: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, position: 'absolute', bottom: 3 },
});
