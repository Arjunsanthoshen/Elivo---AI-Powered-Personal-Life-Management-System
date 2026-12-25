import { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { Button } from '@/components/button';
import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { Controls, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type Period = 'AM' | 'PM';

const HOURS_12 = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'));
const PERIODS: Period[] = ['AM', 'PM'];

const ITEM_HEIGHT = 44;
const VISIBLE_ITEMS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ITEMS;
const WHEEL_PADDING = ITEM_HEIGHT * ((VISIBLE_ITEMS - 1) / 2);
const LOOP_COPIES = 5;
const LOOP_MIDDLE_COPY = 2;

export function to12Hour(value?: string): { hour: string; minute: string; period: Period } {
  if (!value) return { hour: '09', minute: '00', period: 'AM' };
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return { hour: '09', minute: '00', period: 'AM' };
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return { hour: '09', minute: '00', period: 'AM' };
  const period: Period = hh >= 12 ? 'PM' : 'AM';
  const hour12 = hh % 12 === 0 ? 12 : hh % 12;
  return {
    hour: String(hour12).padStart(2, '0'),
    minute: String(mm).padStart(2, '0'),
    period,
  };
}

export function to24Hour(hour12: string, minute: string, period: Period): string {
  const h = Number(hour12);
  const m = Number(minute);
  const validHour = Number.isInteger(h) && h >= 1 && h <= 12 ? h : 9;
  const validMinute = Number.isInteger(m) && m >= 0 && m <= 59 ? m : 0;
  let hh = validHour % 12;
  if (period === 'PM') hh += 12;
  return `${String(hh).padStart(2, '0')}:${String(validMinute).padStart(2, '0')}`;
}

export function formatTime12Hour(value?: string): string {
  const trimmed = value?.trim() || '';
  if (!trimmed) return '';
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return '';
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  const period: Period = hh >= 12 ? 'PM' : 'AM';
  const hour12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${hour12}:${String(mm).padStart(2, '0')} ${period}`;
}

export function wrapWheelIndex(rawIndex: number, length: number): number {
  if (length <= 0) return 0;
  return ((rawIndex % length) + length) % length;
}

export function recenterWheelIndex(rawIndex: number, length: number): number {
  return LOOP_MIDDLE_COPY * length + wrapWheelIndex(rawIndex, length);
}

function clampIndex(offsetY: number, length: number): number {
  const raw = Math.round(offsetY / ITEM_HEIGHT);
  return Math.max(0, Math.min(length - 1, raw));
}

function WheelColumn({
  items,
  selectedValue,
  onSelect,
  accessibilityPrefix,
  open,
  loop = false,
  flex = 1,
}: {
  items: string[];
  selectedValue: string;
  onSelect: (value: string) => void;
  accessibilityPrefix: string;
  open: boolean;
  loop?: boolean;
  flex?: number;
}) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const recenterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baseLength = items.length;
  const renderedItems = loop
    ? Array.from({ length: baseLength * LOOP_COPIES }, (_, i) => items[i % baseLength])
    : items;
  const selectedBaseIndex = Math.max(0, items.indexOf(selectedValue));
  const middleStart = LOOP_MIDDLE_COPY * baseLength;
  const middleEnd = (LOOP_MIDDLE_COPY + 1) * baseLength;
  const centeredStartIndex = loop ? middleStart + selectedBaseIndex : selectedBaseIndex;
  const [initialIndex] = useState(centeredStartIndex);
  const [visualIndex, setVisualIndex] = useState(centeredStartIndex);

  function clearRecenterTimer() {
    if (recenterTimerRef.current) {
      clearTimeout(recenterTimerRef.current);
      recenterTimerRef.current = null;
    }
  }

  useEffect(() => {
    return () => clearRecenterTimer();
  }, []);

  useEffect(() => {
    if (!open) return;
    const targetIndex = loop ? middleStart + selectedBaseIndex : selectedBaseIndex;
    const targetY = targetIndex * ITEM_HEIGHT;
    const timer = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: targetY, animated: false });
      setVisualIndex(targetIndex);
    }, 0);
    return () => clearTimeout(timer);
    // Align once when the modal opens; subsequent changes come from scroll/tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function normalizeLoopPosition(rawIndex: number) {
    if (!loop) return;
    if (rawIndex < middleStart || rawIndex >= middleEnd) {
      const recentered = recenterWheelIndex(rawIndex, baseLength);
      scrollRef.current?.scrollTo({ y: recentered * ITEM_HEIGHT, animated: false });
      setVisualIndex(recentered);
    }
  }

  function scheduleSilentRecenter(rawIndex: number, delayMs = 220) {
    if (!loop || (rawIndex >= middleStart && rawIndex < middleEnd)) return;
    clearRecenterTimer();
    recenterTimerRef.current = setTimeout(() => {
      recenterTimerRef.current = null;
      normalizeLoopPosition(rawIndex);
    }, delayMs);
  }

  function commitOffset(offsetY: number, options: { snap?: boolean; recenter?: boolean } = {}) {
    const rawIndex = clampIndex(offsetY, renderedItems.length);
    const nextBaseIndex = loop ? wrapWheelIndex(rawIndex, baseLength) : rawIndex;
    const nextValue = items[nextBaseIndex];
    if (visualIndex !== rawIndex) setVisualIndex(rawIndex);
    if (nextValue !== selectedValue) {
      onSelect(nextValue);
    }
    if (options.snap) {
      // Snap to the adjacent rawIndex so 12 -> 01 / 59 -> 00 moves forward
      // smoothly; silently jump back to the middle copy afterwards.
      const exactY = rawIndex * ITEM_HEIGHT;
      if (Math.abs(offsetY - exactY) > 0.5) {
        scrollRef.current?.scrollTo({ y: exactY, animated: true });
        scheduleSilentRecenter(rawIndex, 220);
      } else {
        normalizeLoopPosition(rawIndex);
      }
      return;
    }
    if (options.recenter) {
      normalizeLoopPosition(rawIndex);
    }
  }

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    clearRecenterTimer();
    commitOffset(event.nativeEvent.contentOffset.y);
  }

  function handleMomentumEnd(event: NativeSyntheticEvent<NativeScrollEvent>) {
    clearRecenterTimer();
    commitOffset(event.nativeEvent.contentOffset.y, { recenter: true });
  }

  function handleDragEnd(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const velocityY = event.nativeEvent.velocity?.y ?? 0;
    if (Math.abs(velocityY) < 0.05) {
      commitOffset(event.nativeEvent.contentOffset.y, { snap: true });
    }
  }

  function handleTap(item: string, index: number) {
    clearRecenterTimer();
    setVisualIndex(index);
    onSelect(item);
    scrollRef.current?.scrollTo({ y: index * ITEM_HEIGHT, animated: true });
    scheduleSilentRecenter(index, 260);
  }

  return (
    <View style={[styles.wheelColumn, { flex }]}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        scrollEventThrottle={16}
        contentOffset={{ x: 0, y: initialIndex * ITEM_HEIGHT }}
        contentContainerStyle={styles.wheelContent}
        onScroll={handleScroll}
        onMomentumScrollEnd={handleMomentumEnd}
        onScrollEndDrag={handleDragEnd}>
        {renderedItems.map((item, index) => {
          const distance = Math.abs(index - visualIndex);
          const isSelected = distance === 0;
          const opacity = isSelected ? 1 : distance === 1 ? 0.62 : 0.32;
          const isMiddleCopy = !loop || (index >= middleStart && index < middleEnd);
          return (
            <Pressable
              key={`${loop ? Math.floor(index / baseLength) : 0}-${item}`}
              accessibilityRole="button"
              accessibilityLabel={`${accessibilityPrefix} ${item}`}
              accessibilityState={{ selected: isSelected }}
              importantForAccessibility={isMiddleCopy ? 'yes' : 'no-hide-descendants'}
              onPress={() => handleTap(item, index)}
              style={styles.wheelItem}>
              <ThemedText
                style={[
                  styles.wheelText,
                  {
                    opacity,
                    fontWeight: isSelected ? '700' : '500',
                    fontSize: isSelected ? 22 : 18,
                  },
                ]}
                themeColor={isSelected ? 'accent' : 'textSecondary'}>
                {item}
              </ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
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
  const [draftPeriod, setDraftPeriod] = useState<Period>('AM');
  const display24 = value?.trim() || '';
  const display12 = formatTime12Hour(display24);

  function openPicker() {
    if (disabled) return;
    const initial = to12Hour(display24);
    setDraftHour(initial.hour);
    setDraftMinute(initial.minute);
    setDraftPeriod(initial.period);
    setOpen(true);
  }

  function confirm() {
    onChange(to24Hour(draftHour, draftMinute, draftPeriod));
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
        accessibilityLabel={display12 ? `${label}: ${display12}` : `${label}: Not set`}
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
        <Glyph ios="clock" icon="schedule" size={18} color={display12 ? theme.accent : theme.placeholder} />
        <ThemedText
          numberOfLines={1}
          style={[Typography.input, { fontWeight: display12 ? '600' : '400' }]}
          themeColor={display12 ? 'text' : 'textSecondary'}>
          {display12 || 'Time'}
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
              <ThemedText
                style={[Typography.wordmark, styles.previewText]}
                themeColor="accent">
                {draftHour}:{draftMinute} {draftPeriod}
              </ThemedText>
            </View>

            <View style={styles.labelRow}>
              <ThemedText style={[Typography.compact, styles.columnLabel, { flex: 1 }]} themeColor="textSecondary">Hour</ThemedText>
              <View style={styles.colonSpacer} />
              <ThemedText style={[Typography.compact, styles.columnLabel, { flex: 1 }]} themeColor="textSecondary">Minute</ThemedText>
              <View style={styles.periodSpacer} />
              <ThemedText style={[Typography.compact, styles.columnLabel, { flex: 0.9 }]} themeColor="textSecondary">Period</ThemedText>
            </View>

            <View style={[styles.wheelFrame, { backgroundColor: theme.backgroundElement, borderColor: theme.divider }]}>
              {/* Fixed center selection highlight: numbers scroll vertically behind it. */}
              <View
                pointerEvents="none"
                style={[
                  styles.selectionBand,
                  {
                    backgroundColor: theme.tile,
                    borderColor: theme.accent,
                  },
                ]}
              />

              <WheelColumn
                items={HOURS_12}
                selectedValue={draftHour}
                onSelect={setDraftHour}
                accessibilityPrefix="Hour"
                open={open}
                loop
                flex={1}
              />
              <ThemedText style={styles.colon} themeColor="accent">:</ThemedText>
              <WheelColumn
                items={MINUTES}
                selectedValue={draftMinute}
                onSelect={setDraftMinute}
                accessibilityPrefix="Minute"
                open={open}
                loop
                flex={1}
              />
              <View style={styles.periodSpacer} />
              <WheelColumn
                items={PERIODS}
                selectedValue={draftPeriod}
                onSelect={(next) => setDraftPeriod(next === 'PM' ? 'PM' : 'AM')}
                accessibilityPrefix="Period"
                open={open}
                flex={0.9}
              />
            </View>

            <View style={styles.actions}>
              {optional && !!display24 && (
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
    minWidth: 112,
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
  previewText: {
    fontSize: 28,
    letterSpacing: 0.8,
    fontVariant: ['tabular-nums'],
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    marginBottom: -6,
  },
  columnLabel: {
    textAlign: 'center',
    fontWeight: '600',
  },
  colonSpacer: {
    width: 14,
  },
  periodSpacer: {
    width: 8,
  },
  wheelFrame: {
    height: WHEEL_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderRadius: Controls.radius + 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  selectionBand: {
    position: 'absolute',
    left: 10,
    right: 10,
    top: WHEEL_PADDING,
    height: ITEM_HEIGHT,
    borderRadius: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    opacity: 0.9,
  },
  wheelColumn: {
    height: WHEEL_HEIGHT,
  },
  wheelContent: {
    paddingVertical: WHEEL_PADDING,
  },
  wheelItem: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelText: {
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  colon: {
    width: 14,
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
});
