import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Keyboard, View } from 'react-native';
import { Button } from '@/components/button';
import {
  categories,
  sample,
  sources,
  type Source,
  type Category,
  type Details,
} from '@/components/documents/data';
import { DocumentScreen, icons, styles } from '@/components/documents/ui';
import { useVault } from '@/components/documents/vault';
import { FormInput } from '@/components/form-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function Review() {
  const { source, category } = useLocalSearchParams<{ source: Source; category: Category }>();
  const { add } = useVault();
  const [details, setDetails] = useState(sample);
  const theme = useTheme();
  const card = useCardStyle();
  const valid = Object.values(details).every((value) => value.trim());
  function confirm() {
    Keyboard.dismiss();
    add({
      ...sources[source === 'choose' ? 'choose' : 'scan'].file,
      category: categories.includes(category) ? category : 'Insurance',
      details,
    });
    router.dismissTo('/documents');
  }
  return (
    <DocumentScreen
      hero="review"
      footer={
        <Button
          label="Confirm Details"
          icon={icons.check}
          tintIcon
          disabled={!valid}
          onPress={confirm}
        />
      }>
      {(Object.keys(sample) as (keyof Details)[]).map((label) => {
        const date = label === 'Renewal date';
        const pending = date || details[label] !== sample[label];
        const color = pending ? theme.warning : theme.success;
        return (
          <View key={label} style={[card, { padding: 12, gap: Spacing.two }]}>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}>
              <ThemedText style={styles.label}>{label}</ThemedText>
              <ThemedText
                style={[
                  Typography.caption,
                  {
                    fontWeight: '700',
                    color,
                    backgroundColor: color + '1C',
                    borderRadius: 18,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  },
                ]}>
                {pending ? '◷  Pending' : '✓  Verified'}
              </ThemedText>
            </View>
            <FormInput
              label={label}
              icon={date ? icons.calendar : icons.edit}
              value={details[label]}
              autoCapitalize="words"
              onChangeText={(text) => setDetails({ ...details, [label]: text })}
              error={details[label].trim() ? undefined : 'Required'}
            />
          </View>
        );
      })}
      <ThemedText style={Typography.caption} themeColor="textSecondary">
        Sample extraction and verification. Changes last until you leave the vault.
      </ThemedText>
    </DocumentScreen>
  );
}
