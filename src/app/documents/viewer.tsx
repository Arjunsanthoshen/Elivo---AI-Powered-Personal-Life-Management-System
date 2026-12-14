import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { PagePreview } from '@/components/documents/page-preview';
import { DocumentScreen, Icon, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function Viewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { files } = useVault();
  const file = files.find((item) => item.id === id);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [shareError, setShareError] = useState(false);
  const theme = useTheme();
  const card = useCardStyle();
  if (!file)
    return (
      <DocumentScreen footer={null}>
        <ThemedText>Document unavailable. Return to the vault to select a sample.</ThemedText>
      </DocumentScreen>
    );
  const count = 'Page ' + (page + 1) + ' of ' + file.sections.length;
  async function share() {
    setShareError(false);
    try {
      await Share.share({ message: 'Elivo demo document: ' + file?.name });
    } catch {
      setShareError(true);
    }
  }
  function arrow(direction: -1 | 1) {
    const disabled = !file?.sections[page + direction];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={direction === 1 ? 'Next page' : 'Previous page'}
        disabled={disabled}
        accessibilityState={{ disabled }}
        style={[card, styles.center, { width: 44, height: 44, opacity: disabled ? 0.45 : 1 }]}
        onPress={() => setPage(page + direction)}>
        <Icon name="next" rotation={direction === 1 ? 0 : 180} />
      </Pressable>
    );
  }
  return (
    <DocumentScreen
      footer={
        <View style={[styles.row, { justifyContent: 'space-around', paddingVertical: 0 }]}>
          {arrow(-1)}
          <ThemedText accessibilityLiveRegion="polite" type="smallBold">
            {count}
          </ThemedText>
          {arrow(1)}
        </View>
      }>
      <View style={[styles.row, { paddingHorizontal: 0 }]}>
        <View
          style={{
            backgroundColor: theme.error,
            paddingHorizontal: 4,
            paddingVertical: 7,
            borderRadius: 4,
          }}>
          <ThemedText themeColor="background" style={[Typography.compact, { fontWeight: '800' }]}>
            PDF
          </ThemedText>
        </View>
        <View style={{ flex: 1 }}>
          <ThemedText style={styles.label}>{file.name}</ThemedText>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            {count}
          </ThemedText>
        </View>
        <Pressable
          accessibilityLabel="Share sample filename"
          accessibilityRole="button"
          hitSlop={8}
          onPress={share}>
          <ThemedText type="smallBold" themeColor="accent">
            Share
          </ThemedText>
        </Pressable>
        <Pressable
          accessibilityLabel={zoom ? 'Reset zoom' : 'Zoom in'}
          accessibilityRole="button"
          hitSlop={6}
          onPress={() => setZoom(!zoom)}
          style={{ paddingHorizontal: 6 }}>
          {zoom ? <ThemedText type="smallBold">1×</ThemedText> : <Icon name="zoom" size={25} />}
        </Pressable>
      </View>
      <PagePreview file={file} page={page} zoom={zoom} />
      <ThemedText themeColor="textSecondary" style={[Typography.caption, { textAlign: 'center' }]}>
        {shareError
          ? 'Sharing is unavailable on this device.'
          : 'Sample preview • Share sends the filename only.'}
      </ThemedText>
    </DocumentScreen>
  );
}
