import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const HOURS = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'));

function parseTime(value?: string): { hour: string; minute: string } {
  if (!value) return { hour: '09', minute: '00' };
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return { hour: '09', minute: '00' };
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return { hour: '09', minute: '00' };
  return { hour: String(hh).padStart(2, '0'), minute: String(mm).padStart(2, '0') };
}

export function ReminderTimePicker({
  value,
  onChange,
  disabled,
  optional = false,
  label = 'Reminder time',
}: {
  value?: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  optional?: boolean;
  label?: string;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [draftHour, setDraftHour] = useState('09');
  const [draftMinute, setDraftMinute] = useState('00');
  const display = value?.trim() || '';

  function openPicker() {
    if (disabled) return;
    const initial = parseTime(display);
    setDraftHour(initial.hour);
    setDraftMinute(initial.minute);
    setOpen(true);
  }

  function confirm() {
    onChange(`${draftHour}:${draftMinute}`);
    setOpen(false);
  }

  function clear() {
    onChange('');
    setOpen(false);
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={display ? `${label}: ${display}` : `${label}: Not set`}
        accessibilityHint="Opens time picker"
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={openPicker}
        style={({ pressed }) => [
          styles.trigger,
          {
            borderColor: open ? theme.accent : theme.inputBorder,
            backgroundColor: theme.input,
            opacity: disabled ? 0.55 : pressed ? 0.78 : 1,
          },
        ]}>
        <Glyph ios="clock" icon="schedule" size={18} color={display ? theme.accent : theme.placeholder} />
        <ThemedText
          numberOfLines={1}
          style={[Typography.input, { fontWeight: display ? '600' : '400' }]}
          themeColor={display ? 'text' : 'textSecondary'}>
          {display || 'Time'}
        </ThemedText>
      </Pressable>

      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={[styles.backdrop, { backgroundColor: theme.scrim }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close time picker"
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                backgroundColor: theme.card,
                borderColor: theme.divider,
                shadowColor: theme.shadow,
              },
            ]}>
            <View style={styles.handleWrap}>
              <View style={[styles.handle, { backgroundColor: theme.divider }]} />
            </View>
            <View style={styles.header}>
              <ThemedText accessibilityRole="header" style={Typography.heading}>Select Time</ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={() => setOpen(false)}
                style={styles.closeBtn}>
                <Glyph ios="xmark" icon="close" size={20} color={theme.textSecondary} />
              </Pressable>
            </View>

            <View style={[styles.preview, { backgroundColor: theme.tile, borderColor: theme.divider }]}>
              <Glyph ios="clock" icon="schedule" size={22} color={theme.accent} />
              <ThemedText style={[Typography.wordmark, { fontSize: 28, letterSpacing: 1 }]} themeColor="accent">
                {draftHour}:{draftMinute}
              </ThemedText>
            </View>

            <View style={styles.columns}>
              <View style={styles.column}>
                <ThemedText style={[Typography.compact, styles.columnLabel]} themeColor="textSecondary">Hour</ThemedText>
                <ScrollView style={[styles.list, { borderColor: theme.divider, backgroundColor: theme.backgroundElement }]} contentContainerStyle={styles.listContent}>
                  {HOURS.map(hour => {
                    const active = hour === draftHour;
                    return (
                      <Pressable
                        key={hour}
                        accessibilityRole="button"
                        accessibilityLabel={`Hour ${hour}`}
                        accessibilityState={{ selected: active }}
                        onPress={() => setDraftHour(hour)}
                        style={[styles.option, active && { backgroundColor: theme.button }]}>
                        <ThemedText
                          style={[Typography.body, { fontWeight: active ? '700' : '500' }]}
                          themeColor={active ? 'onButton' : 'text'}>
                          {hour}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
              <ThemedText style={[Typography.heading, { marginTop: 22 }]} themeColor="textSecondary">:</ThemedText>
              <View style={styles.column}>
                <ThemedText style={[Typography.compact, styles.columnLabel]} themeColor="textSecondary">Minute</ThemedText>
                <ScrollView style={[styles.list, { borderColor: theme.divider, backgroundColor: theme.backgroundElement }]} contentContainerStyle={styles.listContent}>
                  {MINUTES.map(minute => {
                    const active = minute === draftMinute;
                    return (
                      <Pressable
                        key={minute}
                        accessibilityRole="button"
                        accessibilityLabel={`Minute ${minute}`}
                        accessibilityState={{ selected: active }}
                        onPress={() => setDraftMinute(minute)}
                        style={[styles.option, active && { backgroundColor: theme.button }]}>
                        <ThemedText
                          style={[Typography.body, { fontWeight: active ? '700' : '500' }]}
                          themeColor={active ? 'onButton' : 'text'}>
                          {minute}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            </View>

            <View style={styles.actions}>
              {optional && !!display && (
                <View style={{ flex: 1 }}>
                  <Button label="Clear" variant="outline" onPress={clear} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Button label="Set Time" onPress={confirm} />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: Controls.height,
    minWidth: 102,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: Controls.radius,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: Controls.radius + 8,
    borderTopRightRadius: Controls.radius + 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
    gap: 12,
    elevation: 10,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 1,
    shadowRadius: 16,
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: Controls.radius,
    borderWidth: StyleSheet.hairlineWidth,
  },
  columns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  column: {
    flex: 1,
    gap: 6,
  },
  columnLabel: {
    textAlign: 'center',
    fontWeight: '600',
  },
  list: {
    height: 210,
    borderRadius: Controls.radius,
    borderWidth: StyleSheet.hairlineWidth,
  },
  listContent: {
    padding: 6,
    gap: 4,
  },
  option: {
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
});
