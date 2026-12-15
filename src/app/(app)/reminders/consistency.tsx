import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { Icon, icons, ModuleScreen, styles } from '@/components/module-screen';
import { fileById, openFile, PdfBadge } from '@/components/reminders/ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const sources = [fileById('employment')!, fileById('rental')!];
export default function Consistency() {
  const theme = useTheme();
  const card = useCardStyle();
  const [choosing, setChoosing] = useState(false);
  return (
    <ModuleScreen
      hero="consistency"
      footer={
        choosing ? (
          <View style={{ gap: Spacing.two }}>
            <ThemedText type="smallBold">Choose a source to review</ThemedText>
            {sources.map((source) => (
              <Button
                key={source.id}
                label={source.name}
                variant="outline"
                onPress={() => openFile(source.id)}
              />
            ))}
            <Button label="Close" onPress={() => setChoosing(false)} />
          </View>
        ) : (
          <Button
            label="Review Sources"
            icon={icons.review}
            tintIcon
            onPress={() => setChoosing(true)}
          />
        )
      }>
      <View
        style={[
          styles.row,
          {
            backgroundColor: theme.error + '0F',
            borderColor: theme.error + '50',
            borderWidth: 1,
            borderRadius: card.borderRadius,
            paddingVertical: Spacing.three,
            alignItems: 'flex-start',
          },
        ]}>
        <Icon name="warning" size={28} color="error" />
        <View style={{ flex: 1 }}>
          <ThemedText themeColor="error" style={Typography.heading}>
            Mismatch Found
          </ThemedText>
          <ThemedText type="small">
            The City field has different values across your documents.
          </ThemedText>
        </View>
      </View>
      <View
        style={{
          backgroundColor: theme.summary,
          padding: Spacing.two,
          gap: Spacing.two,
          borderRadius: card.borderRadius,
        }}>
        <ThemedText style={[Typography.heading, { paddingLeft: Spacing.two }]}>
          Field Comparison
        </ThemedText>
        <View style={card}>
          <View style={styles.row}>
            <Icon name="pin" color="accent" size={26} />
            <View>
              <ThemedText style={Typography.caption}>Field</ThemedText>
              <ThemedText style={Typography.heading}>City</ThemedText>
            </View>
          </View>
          {sources.map((file) => (
            <Pressable
              key={file.id}
              accessibilityRole="button"
              onPress={() => openFile(file.id)}
              style={[styles.row, { borderTopWidth: 1, borderColor: theme.divider }]}>
              <PdfBadge />
              <View style={{ flex: 1, gap: Spacing.one }}>
                <ThemedText type="smallBold">{file.name}</ThemedText>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: Spacing.two,
                    flexWrap: 'wrap',
                  }}>
                  <ThemedText type="small">City</ThemedText>
                  <ThemedText
                    type="smallBold"
                    style={{
                      backgroundColor: theme.tile,
                      paddingHorizontal: 14,
                      paddingVertical: 3,
                      borderRadius: 18,
                    }}>
                    {file.details?.City}
                  </ThemedText>
                </View>
              </View>
              <Icon name="open" color="accent" size={16} />
            </Pressable>
          ))}
        </View>
      </View>
      <ThemedText themeColor="textSecondary" style={Typography.caption}>
        Sample comparison. Neither value has been verified.
      </ThemedText>
    </ModuleScreen>
  );
}
