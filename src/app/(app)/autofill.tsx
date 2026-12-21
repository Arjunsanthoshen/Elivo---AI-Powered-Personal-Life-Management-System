import { useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { useProfile } from '@/components/profile/provider';
import { ModuleScreen, styles } from '@/components/module-screen';
import { labels, validate } from '@/components/profile/fields';
import { Badge, FieldIcon, FieldInput, ProfileHeading, ProfileStatus } from '@/components/profile/ui';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const fields = ['name', 'city', 'degree', 'phone'] as const;
type Key = (typeof fields)[number];
type FormEntry = { field: Key; value: string };
export default function Autofill() {
  const { profile, education, retry } = useProfile();
  const values = { name: profile.data?.name ?? '', city: profile.data?.city ?? '', phone: profile.data?.phone ?? '', degree: education.data?.[0]?.value ?? '' };
  const theme = useTheme();
  const card = useCardStyle();
  const [checked, setChecked] = useState({ name: true, city: true, degree: true, phone: false });
  const selected = fields.filter((field) => checked[field] && values[field]);
  const [review, setReview] = useState<FormEntry[]>();
  const [attempt, setAttempt] = useState(false);
  const [applied, setApplied] = useState(false);
  function confirm() {
    Keyboard.dismiss();
    setAttempt(true);
    if (!review?.length || review.some(({ field, value }) => validate(field, value, true))) return;
    setApplied(true);
  }
  return (
    <ModuleScreen
      footer={
        <Button
          label="Review & Apply"
          disabled={!selected.length}
          onPress={() => {
            setApplied(false);
            setAttempt(false);
            setReview(selected.map((field) => ({ field, value: values[field] })));
          }}
        />
      }>
      <ProfileHeading autofill />
      <ProfileStatus {...profile} retry={retry} />
      <ProfileStatus {...education} retry={retry} />
      <View style={{ gap: 4 }}>
        {fields.map((field) => {
          const optional = field === 'phone';
          const title = field === 'name' ? 'Name' : labels[field];
          return (
            <Pressable
              key={field}
              accessibilityRole="checkbox"
              accessibilityLabel={title + (optional ? ' (Optional)' : '') + ', ' + values[field]}
              aria-checked={checked[field] && !!values[field]}
              disabled={!values[field]}
              onPress={() => setChecked((prev) => ({ ...prev, [field]: !prev[field] }))}
              style={[card, styles.row, { minHeight: 68, gap: 9, paddingHorizontal: 11 }]}>
              <View
                style={[
                  styles.center,
                  {
                    width: 23,
                    height: 23,
                    borderRadius: 5,
                    borderWidth: 2,
                    borderColor: checked[field] && values[field] ? theme.button : theme.border,
                    backgroundColor: checked[field] && values[field] ? theme.button : theme.card,
                  },
                ]}>
                {checked[field] && !!values[field] && (
                  <Glyph ios="checkmark" icon="check" color={theme.onButton} size={18} />
                )}
              </View>
              <FieldIcon field={field} />
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>
                  {title}
                  {optional ? ' (Optional)' : ''}
                </ThemedText>
                <ThemedText
                  themeColor={checked[field] && values[field] ? 'text' : 'textSecondary'}
                  style={Typography.caption}>
                  {values[field] || 'Not provided'}
                </ThemedText>
              </View>
              {!optional && !!values[field] && <Badge>Suggested</Badge>}
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.row, { paddingHorizontal: 4, paddingVertical: 2 }]}>
        <Glyph ios="info.circle" icon="info" size={21} />
        <View style={{ flex: 1, gap: 4 }}>
          <ThemedText style={Typography.caption}>
            Review and edit suggestions from your Elivo profile before applying them.
          </ThemedText>
          <ThemedText style={Typography.caption} themeColor="textSecondary">
            This demo fills a sample form inside Elivo only. Android Autofill is not connected.
          </ThemedText>
        </View>
      </View>
      {review && (
        <Dialog
          title={applied ? 'Sample form filled' : 'Review sample form'}
          close={() => setReview(undefined)}
          cancel={applied ? 'Done' : 'Cancel'}>
          {!applied ? (
            <>
              <ThemedText type="small">
                Only these values will be applied. Edits won’t change your profile.
              </ThemedText>
              {review.map(({ field, value }) => (
                <FieldInput
                  key={field}
                  field={field}
                  value={value}
                  error={attempt ? validate(field, value) : undefined}
                  change={(text) =>
                    setReview(
                      review.map((entry) =>
                        entry.field === field ? { field, value: text } : entry,
                      ),
                    )
                  }
                />
              ))}
              <Button label="Confirm & Apply" onPress={confirm} />
            </>
          ) : (
            <>
              <ThemedText themeColor="success" accessibilityRole="alert">
                Selected values applied successfully in Elivo.
              </ThemedText>
              {review.map(({ field, value }) => (
                <View key={field} style={{ gap: 4 }}>
                  <ThemedText type="smallBold">{labels[field]}</ThemedText>
                  <ThemedText
                    selectable
                    style={{
                      backgroundColor: theme.input,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: theme.inputBorder,
                      padding: 10,
                    }}>
                    {value}
                  </ThemedText>
                </View>
              ))}
            </>
          )}
        </Dialog>
      )}
    </ModuleScreen>
  );
}
