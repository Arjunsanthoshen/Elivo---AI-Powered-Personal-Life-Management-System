import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Icon, styles } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { dayDate, dayNumber, formatDate, today } from './data';

export function Calendar({ value, select }: { value: number; select: (day: number) => void }) {
  const theme = useTheme();
  const [cursor, setCursor] = useState(value);
  const date = dayDate(cursor);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const start = dayNumber(year, month, 1);
  const length = dayNumber(year, month + 1, 1) - start;
  const offset = dayDate(start).getUTCDay();
  function arrow(step: number) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={step === 1 ? 'Next month' : 'Previous month'}
        onPress={() => setCursor(dayNumber(year, month + step, 1))}
        style={[styles.center, { width: 44, height: 44 }]}>
        <Icon name="next" rotation={step === 1 ? 0 : 180} color="accent" />
      </Pressable>
    );
  }
  return (
    <View style={{ backgroundColor: theme.summary, padding: Spacing.one }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {arrow(-1)}
        <ThemedText type="smallBold">
          {date.toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' })}
        </ThemedText>
        {arrow(1)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((name) => (
          <ThemedText
            themeColor="textSecondary"
            key={name}
            style={[Typography.caption, { width: '14.2857%', textAlign: 'center' }]}>
            {name}
          </ThemedText>
        ))}
        {Array.from({ length: offset + length }, (_, index) => {
          const day = start + index - offset;
          const selected = value === day;
          return index < offset ? (
            <View key={index} style={{ width: '14.2857%' }} />
          ) : (
            <Pressable
              key={index}
              accessibilityRole="button"
              accessibilityLabel={formatDate(day)}
              accessibilityState={{ selected }}
              onPress={() => select(day)}
              style={[
                styles.center,
                { width: '14.2857%', minHeight: 40, borderRadius: 20 },
                selected && { backgroundColor: theme.button },
              ]}>
              <ThemedText type="smallBold" themeColor={selected ? 'onButton' : 'text'}>
                {index - offset + 1}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => select(today())}
        style={[styles.center, { minHeight: 40 }]}>
        <ThemedText type="smallBold" themeColor="accent">
          Today
        </ThemedText>
      </Pressable>
    </View>
  );
}
