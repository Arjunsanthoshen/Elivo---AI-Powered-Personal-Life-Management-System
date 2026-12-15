import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { categories, sources, type Source, type Category } from '@/components/documents/data';
import { DocumentScreen, FileRow, Icon, icons, styles } from '@/components/documents/ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function Upload() {
  const [source, setSource] = useState<Source | null>('scan');
  const [category, setCategory] = useState<Category>('Insurance');
  const [expanded, setExpanded] = useState(false);
  const theme = useTheme();
  const card = useCardStyle();
  return (
    <DocumentScreen
      hero="upload"
      footer={
        <Button
          label="Upload"
          icon={icons.cloud}
          tintIcon
          disabled={!source}
          onPress={() =>
            source && router.push({ pathname: '/documents/review', params: { source, category } })
          }
        />
      }>
      <View style={{ flexDirection: 'row', gap: Spacing.three }}>
        {(['scan', 'choose'] as const).map((key) => {
          const selected = source === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => setSource(key)}
              style={[
                card,
                styles.center,
                {
                  flex: 1,
                  minHeight: 136,
                  paddingTop: 28,
                  paddingBottom: 12,
                  gap: Spacing.two,
                  borderWidth: 1.5,
                },
                selected && { borderColor: theme.accent, backgroundColor: theme.tile },
              ]}>
              <View
                style={{
                  position: 'absolute',
                  right: 10,
                  top: 10,
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  borderWidth: 2,
                  borderColor: selected ? theme.accent : theme.border,
                  padding: 2,
                }}>
                {selected && (
                  <View style={{ flex: 1, borderRadius: 10, backgroundColor: theme.accent }} />
                )}
              </View>
              <Icon name={key} size={38} color={key === 'scan' ? 'accent' : 'info'} />
              <ThemedText style={[styles.label, { textAlign: 'center' }]}>
                {sources[key].label.replace(' ', '\n')}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      <ThemedText themeColor="textSecondary" style={Typography.caption}>
        Demo only. Both options use sample PDFs. No files are uploaded.
      </ThemedText>
      <View style={{ gap: Spacing.two }}>
        <ThemedText style={styles.label}>Selected File</ThemedText>
        {source ? (
          <FileRow file={sources[source].file} onRemove={() => setSource(null)} />
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            Choose a sample above to continue.
          </ThemedText>
        )}
      </View>
      <View style={{ gap: Spacing.two }}>
        <ThemedText style={styles.label}>Category</ThemedText>
        <View style={card}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpanded(!expanded)}
            style={styles.row}>
            <Icon name="shield" color="accent" />
            <ThemedText style={{ flex: 1 }}>{category}</ThemedText>
            <Icon name="next" rotation={expanded ? -90 : 90} size={18} />
          </Pressable>
          {expanded &&
            categories.map((value) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: category === value }}
                onPress={() => {
                  setCategory(value);
                  setExpanded(false);
                }}
                style={[styles.row, { borderTopWidth: 1, borderColor: theme.divider }]}>
                <ThemedText style={{ flex: 1 }}>{value}</ThemedText>
                {category === value && <Icon name="check" color="accent" />}
              </Pressable>
            ))}
        </View>
      </View>
    </DocumentScreen>
  );
}
