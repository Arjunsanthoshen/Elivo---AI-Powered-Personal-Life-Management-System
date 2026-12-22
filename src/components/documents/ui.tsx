import { ActivityIndicator, Pressable, View } from 'react-native';
import { useState } from 'react';
import { Button } from '@/components/button';
import { Icon, styles } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { categories, statusLabel, type VaultFile } from './data';
import { fileType } from './file-type';
import { FileTypeIcon } from './file-type-icon';
import { isProcessing, processingLabel, type ProcessingState } from './processing';
export { ModuleScreen as DocumentScreen, Icon, icons, styles } from '@/components/module-screen';

export function FileRow({ file, onPress, onRemove, processingState }: {
  file: Pick<VaultFile, 'category' | 'name' | 'size' | 'mime_type'> & Partial<Pick<VaultFile, 'processing_status' | 'storage_path'>>;
  onPress?: () => void; onRemove?: () => void; processingState?: ProcessingState & { running?: boolean };
}) {
  const card = useCardStyle();
  const theme = useTheme();
  const format = fileType(file.mime_type, file.name, file.storage_path);
  const status = processingState ? processingLabel(processingState.stage) : file.processing_status && statusLabel(file.processing_status);
  const statusColor = processingState?.error || processingState?.stage.endsWith('_failed') || file.processing_status === 'failed' ? theme.error : processingState?.running || isProcessing(processingState?.stage) || file.processing_status === 'processing' ? theme.info : theme.textSecondary;
  const content = <>
    <FileTypeIcon mimeType={file.mime_type} name={file.name} storagePath={file.storage_path} />
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <ThemedText numberOfLines={2} style={[Typography.link, { lineHeight: 20 }]}>{file.name}</ThemedText>
      <ThemedText themeColor="textSecondary" style={Typography.compact}>{file.category} · {file.size} · {format.label}</ThemedText>
      {status && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>{processingState?.running && <ActivityIndicator size="small" color={theme.accent} />}<ThemedText style={[Typography.compact, { color: statusColor, flexShrink: 1 }]}>{processingState?.error ? 'Processing needs attention' : status}</ThemedText></View>}
    </View>
    {onRemove ? <Pressable accessibilityRole="button" accessibilityLabel="Remove file" onPress={onRemove} style={[styles.center, { width: 40, height: 40 }]}><Icon name="plus" rotation={45} /></Pressable> : onPress && <Icon name="next" size={16} color="textSecondary" />}
  </>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={[file.name, format.label, file.category, file.size, status].filter(Boolean).join(', ')} onPress={onPress} style={({ pressed }) => [card, styles.row, { paddingHorizontal: 12, minHeight: 76, opacity: pressed ? 0.75 : 1 }]}>{content}</Pressable> : <View style={[card, styles.row]}>{content}</View>;
}
export function DocumentStatus({ loading, error, retry }: { loading?: boolean; error?: string; retry?: () => void }) {
  const theme = useTheme();
  if (loading) return <ActivityIndicator color={theme.accent} accessibilityLabel="Loading documents" />;
  if (!error) return null;
  return <View style={{ gap: 8 }}><ThemedText accessibilityRole="alert" themeColor="error">{error}</ThemedText>{retry && <Button label="Retry" variant="outline" onPress={retry} />}</View>;
}
export function CategoryPicker({ value, change, disabled }: { value: string; change: (value: string) => void; disabled?: boolean }) {
  const card = useCardStyle();
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const options: string[] = categories.includes(value as typeof categories[number]) ? [...categories] : [value, ...categories];
  return <View style={{ gap: 8 }}>
    <ThemedText style={styles.label}>Category</ThemedText>
    <View style={card}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded, disabled }} disabled={disabled} onPress={() => setExpanded(!expanded)} style={styles.row}>
        <Icon name="shield" color="accent" /><ThemedText style={{ flex: 1 }}>{value}</ThemedText><Icon name="next" rotation={expanded ? -90 : 90} size={18} />
      </Pressable>
      {expanded && options.map(option => <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: option === value }} disabled={disabled} onPress={() => {change(option);setExpanded(false);}} style={[styles.row, { borderTopWidth: 1, borderColor: theme.divider }]}>
        <ThemedText style={{ flex: 1 }}>{option}</ThemedText>{option === value && <Icon name="check" color="accent" />}
      </Pressable>)}
    </View>
  </View>;
}
