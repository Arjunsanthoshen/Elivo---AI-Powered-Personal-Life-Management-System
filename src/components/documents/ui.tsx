import { ActivityIndicator, Pressable, View } from 'react-native';
import { useState } from 'react';
import { Button } from '@/components/button';
import { Icon, styles } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { categories, expiredStatusLabel, type VaultFile } from './data';
import { fileType } from './file-type';
import { FileTypeIcon } from './file-type-icon';
import { vaultRowStatus, type ProcessingState } from './processing';
export { ModuleScreen as DocumentScreen, Icon, icons, styles } from '@/components/module-screen';

export function FileRow({ file, onPress, onLongPress, onRemove, processingState, matchHint, onReview, selectionMode, selected }: {
  file: Pick<VaultFile, 'category' | 'name' | 'size' | 'mime_type'> & Partial<Pick<VaultFile, 'processing_status' | 'storage_path'>>;
  onPress?: () => void;
  onLongPress?: () => void;
  onRemove?: () => void;
  processingState?: ProcessingState & { running?: boolean };
  matchHint?: string;
  onReview?: () => void;
  selectionMode?: boolean;
  selected?: boolean;
}) {
  const card = useCardStyle();
  const theme = useTheme();
  const format = fileType(file.mime_type, file.name, file.storage_path);
  const status = onRemove ? undefined : vaultRowStatus(file.processing_status, processingState);
  const expired = !onRemove && processingState?.stage === 'completed' ? expiredStatusLabel(processingState.expiryDate) : undefined;
  const reviewAction = !selectionMode && !!onReview && status?.label === 'Needs review';
  const statusColor = status?.tone === 'error'
    ? theme.error
    : status?.tone === 'warning'
      ? theme.warning
      : status?.tone === 'info'
        ? theme.info
        : theme.textSecondary;
  const content = <>
    {selectionMode && (
      <View
        style={[
          styles.center,
          {
            width: 24,
            height: 24,
            borderRadius: 12,
            borderWidth: 1.5,
            borderColor: selected ? theme.button : theme.textSecondary,
            backgroundColor: selected ? theme.button : 'transparent',
          },
        ]}>
        {selected && <Icon name="check" size={16} color="onButton" />}
      </View>
    )}
    <FileTypeIcon mimeType={file.mime_type} name={file.name} storagePath={file.storage_path} />
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <ThemedText numberOfLines={2} style={[Typography.link, { lineHeight: 20 }]}>{file.name}</ThemedText>
      <ThemedText themeColor="textSecondary" style={Typography.compact}>{file.category} · {file.size} · {format.label}</ThemedText>
      {status && !reviewAction && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          {status.active && <ActivityIndicator size="small" color={theme.accent} />}
          <ThemedText style={[Typography.compact, { color: statusColor, fontWeight: status.tone === 'warning' || status.tone === 'error' ? '600' : '400', flexShrink: 1 }]}>
            {status.label}
          </ThemedText>
        </View>
      )}
      {expired && <ThemedText type="smallBold" style={Typography.compact} themeColor="warning">{expired}</ThemedText>}
      {matchHint && !status && (
        <ThemedText numberOfLines={1} themeColor="accent" style={Typography.compact}>
          Matched · {matchHint}
        </ThemedText>
      )}
    </View>
    {!selectionMode && (onRemove ? <Pressable accessibilityRole="button" accessibilityLabel="Remove file" onPress={onRemove} style={[styles.center, { width: 40, height: 40 }]}><Icon name="plus" rotation={45} /></Pressable> : onPress && <Icon name="next" size={16} color="textSecondary" />)}
  </>;
  const a11yLabel = [
    selectionMode ? (selected ? 'Selected' : 'Not selected') : undefined,
    file.name,
    format.label,
    file.category,
    file.size,
    status?.label,
    expired,
  ].filter(Boolean).join(', ');
  const selectedStyle = selectionMode && selected ? { borderColor: theme.accent, backgroundColor: theme.tile } : undefined;
  if (onPress && reviewAction) return <View style={[card, { overflow: 'hidden' }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={a11yLabel} onPress={onPress} onLongPress={onLongPress} delayLongPress={300} style={({ pressed }) => [styles.row, { paddingHorizontal: 12, minHeight: 72, opacity: pressed ? 0.75 : 1 }]}>{content}</Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={`Needs Review: ${file.name}`} onPress={onReview} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, minHeight: 40, borderTopWidth: 1, borderColor: theme.divider, opacity: pressed ? 0.7 : 1 }]}>
      <ThemedText type="smallBold" themeColor="accent">Needs Review</ThemedText><Icon name="next" size={16} color="accent" />
    </Pressable>
  </View>;
  return onPress ? (
    <Pressable
      accessibilityRole={selectionMode ? 'checkbox' : 'button'}
      accessibilityState={selectionMode ? { checked: !!selected } : undefined}
      accessibilityLabel={a11yLabel}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      style={({ pressed }) => [card, styles.row, { paddingHorizontal: 12, minHeight: 72, opacity: pressed ? 0.75 : 1 }, selectedStyle]}>
      {content}
    </Pressable>
  ) : <View style={[card, styles.row]}>{content}</View>;
}
export function DocumentStatus({ loading, error, retry }: { loading?: boolean; error?: string; retry?: () => void }) {
  const theme = useTheme();
  if (loading) return <ActivityIndicator color={theme.accent} accessibilityLabel="Loading documents" />;
  if (!error) return null;
  return <View style={{ gap: 8 }}><ThemedText accessibilityRole="alert" themeColor="error">{error}</ThemedText>{retry && <Button label="Retry" variant="outline" onPress={retry} />}</View>;
}
export function CategoryPicker({ value, change, disabled, label = 'Category', helperText }: {
  value: string;
  change: (value: string) => void;
  disabled?: boolean;
  label?: string;
  helperText?: string;
}) {
  const card = useCardStyle();
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const options: string[] = categories.includes(value as typeof categories[number]) ? [...categories] : [value, ...categories];
  return <View style={{ gap: 4 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      <View style={[card, { flex: 1, minWidth: 0, overflow: 'hidden' }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityState={{ expanded, disabled }} disabled={disabled} onPress={() => setExpanded(!expanded)} style={[styles.row, { minHeight: 46, paddingVertical: 8 }]}>
          <Icon name="shield" color="accent" size={20} /><ThemedText numberOfLines={1} style={{ flex: 1 }}>{value}</ThemedText><Icon name="next" rotation={expanded ? -90 : 90} size={16} color="textSecondary" />
        </Pressable>
        {expanded && options.map(option => <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: option === value }} disabled={disabled} onPress={() => {change(option);setExpanded(false);}} style={[styles.row, { minHeight: 44, paddingVertical: 8, borderTopWidth: 1, borderColor: theme.divider }]}>
          <ThemedText style={{ flex: 1 }}>{option}</ThemedText>{option === value && <Icon name="check" color="accent" size={18} />}
        </Pressable>)}
      </View>
    </View>
    {helperText && <ThemedText themeColor="textSecondary" style={[Typography.compact, { textAlign: 'right', paddingRight: 4 }]}>{helperText}</ThemedText>}
  </View>;
}
