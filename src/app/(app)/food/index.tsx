import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { FoodIllustration } from '@/components/food/illustrations';
import { useFoodLog } from '@/components/food/store';
import { ThemedText } from '@/components/themed-text';
import { Controls, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

export default function CaptureMealScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const {
    selectedImage,
    setSelectedImage,
    mealDescription,
    setMealDescription,
    analyzing,
    analyzeError,
    analyzeMeal,
  } = useFoodLog();

  const [notice, setNotice] = useState<string | null>(null);

  const canAnalyze = (Boolean(selectedImage) || mealDescription.trim().length > 0) && !analyzing;

  async function pickImage(capture: boolean) {
    try {
      if (capture) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setNotice('Camera permission is required to take a meal photo.');
          return;
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setNotice('Gallery permission is required to choose a meal photo.');
          return;
        }
      }

      const result = capture
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            quality: 0.85,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.85,
          });

      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      setSelectedImage({
        uri: asset.uri,
        name: asset.fileName ?? (capture ? 'meal-camera.jpg' : 'meal-gallery.jpg'),
        mimeType: asset.mimeType ?? 'image/jpeg',
        file: asset.file,
      });
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Unable to open image picker on this device.',
      );
    }
  }

  async function handleAnalyze() {
    Keyboard.dismiss();
    const ok = await analyzeMeal();
    if (ok) {
      router.push('/food/estimate');
    }
  }

  const primaryGradient =
    Platform.OS === 'web'
      ? { backgroundImage: theme.buttonGradient }
      : { experimental_backgroundImage: theme.buttonGradient };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <View style={styles.pageWrap}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}>
          <View style={styles.page}>
            <AppHeader />

            <View style={styles.hero}>
              <FoodIllustration kind="camera" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Capture Your Meal
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Take a photo, choose from gallery, or describe your food.
              </ThemedText>
            </View>

            <View style={[card, styles.previewCard]}>
              {selectedImage ? (
                <>
                  <Image
                    source={{ uri: selectedImage.uri }}
                    contentFit="cover"
                    style={styles.previewImage}
                    accessibilityLabel="Selected meal photo"
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear meal photo"
                    onPress={() => setSelectedImage(null)}
                    style={({ pressed }) => [
                      styles.clearButton,
                      { backgroundColor: theme.card, borderColor: theme.divider },
                      pressed && styles.pressed,
                    ]}>
                    <Glyph ios="xmark" icon="close" size={16} color={theme.text} />
                  </Pressable>
                </>
              ) : (
                <View style={[styles.emptyPreview, { backgroundColor: theme.tile }]}>
                  <Glyph
                    ios="photo.on.rectangle.angled"
                    icon="add_photo_alternate"
                    size={36}
                    color={theme.accent}
                  />
                  <ThemedText style={styles.emptyTitle}>No meal photo selected</ThemedText>
                  <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.emptySub]}>
                    Use Camera, Gallery, or describe your meal below.
                  </ThemedText>
                </View>
              )}
            </View>

            <View style={styles.sourceRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Camera"
                onPress={() => void pickImage(true)}
                style={({ pressed }) => [
                  styles.sourceButton,
                  { backgroundColor: theme.card, borderColor: theme.accent },
                  pressed && styles.pressed,
                ]}>
                <Glyph ios="camera.fill" icon="photo_camera" size={20} color={theme.accent} />
                <Text style={[styles.sourceLabel, { color: theme.accent }]}>Camera</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Gallery"
                onPress={() => void pickImage(false)}
                style={({ pressed }) => [
                  styles.sourceButton,
                  { backgroundColor: theme.card, borderColor: theme.accent },
                  pressed && styles.pressed,
                ]}>
                <Glyph ios="photo.fill" icon="photo_library" size={20} color={theme.accent} />
                <Text style={[styles.sourceLabel, { color: theme.accent }]}>Gallery</Text>
              </Pressable>
            </View>

            <View style={styles.textSection}>
              <ThemedText themeColor="textSecondary" style={styles.sectionDividerLabel}>
                Or Type Meal Description
              </ThemedText>

              <View style={[card, styles.descriptionCard]}>
                <View style={styles.descriptionHeader}>
                  <View style={[styles.pencilBadge, { backgroundColor: theme.tile }]}>
                    <Glyph ios="pencil" icon="edit" size={16} color={theme.accent} />
                  </View>
                  <ThemedText style={styles.descriptionTitle}>
                    Log Meal via Text / Description
                  </ThemedText>
                </View>
                <TextInput
                  value={mealDescription}
                  onChangeText={setMealDescription}
                  placeholder="Type what you ate (e.g. '2 rotis, bowl of dal, salad')"
                  placeholderTextColor={theme.placeholder}
                  multiline
                  accessibilityLabel="Meal description"
                  style={[
                    Typography.input,
                    styles.descriptionInput,
                    {
                      backgroundColor: theme.input,
                      borderColor: theme.inputBorder,
                      color: theme.text,
                    },
                  ]}
                />
              </View>
            </View>

            {analyzeError && (
              <View
                style={[
                  styles.errorBox,
                  { backgroundColor: theme.error + '12', borderColor: theme.error + '45' },
                ]}>
                <ThemedText themeColor="error" style={Typography.caption}>
                  {analyzeError}
                </ThemedText>
              </View>
            )}
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Pressable
            accessibilityRole="button"
            disabled={!canAnalyze}
            onPress={() => void handleAnalyze()}
            style={({ pressed }) => [
              styles.ctaButton,
              { backgroundColor: theme.button },
              primaryGradient,
              (!canAnalyze || pressed) && styles.pressed,
            ]}>
            {analyzing ? (
              <ActivityIndicator size="small" color={theme.onButton} />
            ) : (
              <Glyph ios="sparkles" icon="auto_awesome" size={20} color={theme.onButton} />
            )}
            <Text style={[Typography.button, { color: theme.onButton }]}>
              {analyzing ? 'Analyzing Meal...' : 'Analyze Meal'}
            </Text>
          </Pressable>
        </View>
      </View>

      {notice && (
        <Dialog title="Photo Selection" cancel="OK" close={() => setNotice(null)}>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            {notice}
          </ThemedText>
        </Dialog>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  pageWrap: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  scroll: {
    flexGrow: 1,
  },
  page: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  title: {
    fontSize: 24,
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
  },
  previewCard: {
    borderRadius: 20,
    overflow: 'hidden',
    height: 210,
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  clearButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyPreview: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.three,
    gap: Spacing.one,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginTop: 4,
  },
  emptySub: {
    textAlign: 'center',
  },
  sourceRow: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  sourceButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  sourceLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  textSection: {
    gap: Spacing.two,
  },
  sectionDividerLabel: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  descriptionCard: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  descriptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  pencilBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  descriptionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  descriptionInput: {
    minHeight: 72,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    textAlignVertical: 'top',
  },
  errorBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: Spacing.three,
  },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  ctaButton: {
    minHeight: Controls.height,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: Spacing.four,
  },
  pressed: {
    opacity: 0.72,
  },
});
