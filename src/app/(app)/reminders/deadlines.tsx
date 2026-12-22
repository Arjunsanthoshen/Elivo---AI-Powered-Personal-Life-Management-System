import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { ModuleScreen, styles } from '@/components/module-screen';
import { formatDate } from '@/components/reminders/data';
import { useReminders } from '@/components/reminders/store';
import { useVault } from '@/components/documents/vault';
import { openFile } from '@/components/reminders/ui';
import { FileTypeIcon } from '@/components/documents/file-type-icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function Deadlines() {
  const { deadlines, items } = useReminders();
  const { files } = useVault();
  const linked = deadlines.filter(deadline => files.some(file => file.id === deadline.document));
  const card = useCardStyle();
  const theme = useTheme();
  return (
    <ModuleScreen hero="deadlines">
      {linked.map((deadline) => {
        const file = files.find(item => item.id === deadline.document)!;
        const reviewed = items.find((item) => item.id === deadline.id)?.reviewed;
        const color = reviewed ? theme.success : theme.warning;
        return (
          <View key={deadline.id} style={[card, { padding: 14, gap: Spacing.two }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => openFile(file.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <FileTypeIcon mimeType={file.mime_type} name={file.name} storagePath={file.storage_path} />
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>{file.name}</ThemedText>
                <ThemedText style={Typography.caption} themeColor="textSecondary">
                  Detected date: {formatDate(deadline.due)}
                </ThemedText>
              </View>
            </Pressable>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
                alignItems: 'center',
                gap: 12,
              }}>
              <ThemedText
                style={[
                  Typography.caption,
                  {
                    color,
                    backgroundColor: color + '19',
                    fontWeight: '700',
                    borderRadius: 18,
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                  },
                ]}>
                {reviewed ? '✓  Reviewed' : '!   Needs Review'}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'Review ' + file.name}
                onPress={() =>
                  router.push({
                    pathname: '/reminders/details',
                    params: { id: deadline.id, review: '1' },
                  })
                }
                style={[
                  styles.center,
                  {
                    borderRadius: 22,
                    borderColor: theme.accent,
                    borderWidth: 1,
                    minWidth: 94,
                    minHeight: 36,
                  },
                ]}>
                <ThemedText themeColor="accent" type="smallBold">
                  Review
                </ThemedText>
              </Pressable>
            </View>
          </View>
        );
      })}
      <ThemedText themeColor="textSecondary" style={Typography.caption}>
        {linked.length ? 'Review linked document dates.' : 'No detected deadlines linked to your documents yet.'}
      </ThemedText>
    </ModuleScreen>
  );
}
