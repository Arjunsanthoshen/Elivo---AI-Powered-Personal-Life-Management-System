import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { formatDate } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import type { VaultFile } from './data';
import { Icon } from './ui';

export function PagePreview({ file, page, zoom }: { file: VaultFile; page: number; zoom: boolean }) {
  const [width, setWidth] = useState(0);
  const card = useCardStyle();
  const theme = useTheme();
  const { deadlines } = useReminders();
  const deadline = deadlines.find((item) => item.document === file.id);
  const scale = zoom ? 1.5 : 1;
  const title = file.name.replace(/\.pdf$/i, '');
  const details = page === 0 ? file.details : undefined;
  const sections =
    details && !file.sections[page].some((label) => label in details)
      ? Object.entries(details)
      : file.sections[page].map((label) => [label, details?.[label]]);
  return (
    <View
      style={[card, { overflow: 'hidden' }]}
      onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width) - 2)}>
      <ScrollView
        key={String(zoom) + page}
        horizontal
        scrollEnabled={zoom}
        contentContainerStyle={{ flexGrow: 1 }}>
        <View
          style={{
            width: width ? width * scale : undefined,
            padding: 24 * scale,
            gap: 18 * scale,
            minHeight: 460 * scale,
            overflow: 'hidden',
          }}>
          <View
            style={{
              position: 'absolute',
              width: '65%',
              height: 220,
              backgroundColor: theme.unread,
              opacity: 0.18,
              right: '-22%',
              top: -156,
              borderRadius: 140,
            }}
          />
          <View style={{ gap: Spacing.two }}>
            <Icon name="shield" color="accent" size={52 * scale} />
            <ThemedText style={[Typography.wordmark, { fontSize: 27 * scale, lineHeight: 34 * scale }]}>
              {title}
            </ThemedText>
            {page === 0 && deadline && (
              <ThemedText style={{ fontSize: 15 * scale, lineHeight: 22 * scale }} themeColor="accent">
                Due {formatDate(deadline.due)}
              </ThemedText>
            )}
          </View>
          {sections.map(([section, value], index) => (
            <View key={section} style={{ gap: 10 * scale }}>
              <ThemedText
                style={{
                  fontSize: 15 * scale,
                  lineHeight: 24 * scale,
                  fontWeight: '700',
                  backgroundColor: theme.tile,
                  borderRadius: 8,
                  paddingHorizontal: 10,
                }}>
                {section}
              </ThemedText>
              {value ? (
                <ThemedText style={{ fontSize: 16 * scale, lineHeight: 24 * scale }}>{value}</ThemedText>
              ) : (
                <View accessible={false} style={{ gap: 9 * scale, paddingHorizontal: 10 }}>
                  {[100, index === 1 ? 78 : 94, 61].map((length) => (
                    <View key={length} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      {index === 1 && (
                        <View
                          style={{
                            backgroundColor: theme.unread,
                            width: 8 * scale,
                            height: 8 * scale,
                            borderRadius: 8,
                          }}
                        />
                      )}
                      <View
                        style={{
                          width: `${index === 1 ? length * 0.88 : length}%`,
                          backgroundColor: theme.border,
                          opacity: 0.65,
                          height: 7 * scale,
                          borderRadius: 8,
                        }}
                      />
                    </View>
                  ))}
                </View>
              )}
            </View>
          ))}
          <View style={{ marginTop: 'auto', height: 30 * scale }}>
            {[-45, 45].map((left) => (
              <View
                key={left}
                style={{
                  position: 'absolute',
                  width: '120%',
                  height: 140,
                  backgroundColor: theme.unread,
                  opacity: 0.18,
                  left: `${left}%`,
                  top: 12,
                  borderRadius: '50%',
                }}
              />
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
