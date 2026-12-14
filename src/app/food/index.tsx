import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { Dialog, Glyph } from '@/components/dashboard/controls';
import { FoodIllustration } from '@/components/food/illustrations';
import { useFoodLog } from '@/components/food/store';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

function DemoThaliPreview() {
  return (
    <View style={styles.thaliScene} accessibilityLabel="Demo Indian thali with rice, dal, and mixed vegetables">
      <View style={styles.thaliPlate}>
        <View style={styles.riceMound}>
          <View style={styles.riceHighlight} />
        </View>
        <View style={styles.thaliBowls}>
          <View style={styles.katori}>
            <View style={styles.dalFill}>
              <View style={styles.garnishDot} />
            </View>
          </View>
          <View style={styles.katori}>
            <View style={styles.vegFill}>
              <View style={[styles.vegBit, { backgroundColor: '#F97316', top: 10, left: 12 }]} />
              <View style={[styles.vegBit, { backgroundColor: '#16A34A', top: 22, left: 26 }]} />
              <View style={[styles.vegBit, { backgroundColor: '#EAB308', top: 26, left: 10 }]} />
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

export default function CaptureMealScreen() {
  const theme = useTheme();
  const card = useCardStyle();
  const { photoUri, useDemoPhoto, setPhotoUri, resetEstimate } = useFoodLog();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);

  const hasImage = Boolean(photoUri) || useDemoPhoto;

  function openGalleryPicker() {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        const url = URL.createObjectURL(file);
        setPhotoUri(url, false);
      };
      input.click();
      return;
    }
    setGalleryOpen(true);
  }

  function handleAnalyze() {
    resetEstimate();
    router.push('/food/estimate');
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <View style={styles.pageWrap}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.page}>
            <AppHeader />

            <View style={styles.hero}>
              <FoodIllustration kind="camera" />
              <ThemedText accessibilityRole="header" style={[Typography.wordmark, styles.title]}>
                Capture Your Meal
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={[Typography.caption, styles.subtitle]}>
                Take a photo or choose from your gallery to analyze food and calories.
              </ThemedText>
            </View>

            <View style={[card, styles.previewCard]}>
              {hasImage ? (
                <>
                  {photoUri ? (
                    <Image
                      source={{ uri: photoUri }}
                      contentFit="cover"
                      style={styles.previewImage}
                      accessibilityLabel="Selected meal photo"
                    />
                  ) : (
                    <DemoThaliPreview />
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear meal photo"
                    onPress={() => setPhotoUri(null, false)}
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
                  <Glyph ios="photo.on.rectangle.angled" icon="add_photo_alternate" size={38} color={theme.accent} />
                  <ThemedText style={styles.emptyTitle}>No meal photo selected</ThemedText>
                  <ThemedText themeColor="textSecondary" style={Typography.caption}>
                    Use Camera or Gallery below, or restore the demo thali.
                  </ThemedText>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setPhotoUri(null, true)}
                    style={[styles.restorePill, { backgroundColor: theme.card, borderColor: theme.accent }]}>
                    <ThemedText themeColor="accent" style={styles.restoreText}>
                      Use Demo Thali
                    </ThemedText>
                  </Pressable>
                </View>
              )}
            </View>

            <View style={styles.sourceRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Camera"
                onPress={() => setCameraOpen(true)}
                style={({ pressed }) => [card, styles.sourceButton, pressed && styles.pressed]}>
                <View style={[styles.sourceIcon, { backgroundColor: theme.tile }]}>
                  <Glyph ios="camera.fill" icon="photo_camera" size={22} color={theme.accent} />
                </View>
                <ThemedText style={styles.sourceLabel}>Camera</ThemedText>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Gallery"
                onPress={openGalleryPicker}
                style={({ pressed }) => [card, styles.sourceButton, pressed && styles.pressed]}>
                <View style={[styles.sourceIcon, { backgroundColor: theme.tile }]}>
                  <Glyph ios="photo.fill" icon="photo_library" size={22} color={theme.accent} />
                </View>
                <ThemedText style={styles.sourceLabel}>Gallery</ThemedText>
              </Pressable>
            </View>
          </View>
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: theme.background }]}>
          <Button label="Analyze Meal" onPress={handleAnalyze} disabled={!hasImage} />
        </View>
      </View>

      {cameraOpen && (
        <Dialog title="Camera Capture" cancel="Cancel" close={() => setCameraOpen(false)}>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            Capture a live meal photo or use the sample Indian thali photo for local testing.
          </ThemedText>
          <Button
            label="Capture Demo Meal"
            onPress={() => {
              setPhotoUri(null, true);
              setCameraOpen(false);
            }}
          />
        </Dialog>
      )}

      {galleryOpen && (
        <Dialog title="Choose Meal Photo" cancel="Cancel" close={() => setGalleryOpen(false)}>
          <ThemedText themeColor="textSecondary" style={Typography.caption}>
            Select a sample meal image for local testing.
          </ThemedText>
          <Button
            label="Indian Thali (Rice, Dal & Veg)"
            onPress={() => {
              setPhotoUri(null, true);
              setGalleryOpen(false);
            }}
          />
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
    height: 230,
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  thaliScene: {
    flex: 1,
    backgroundColor: '#E8ECEF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thaliPlate: {
    width: 196,
    height: 196,
    borderRadius: 98,
    backgroundColor: '#FFFFFF',
    borderWidth: 6,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 10,
  },
  riceMound: {
    width: 96,
    height: 76,
    borderRadius: 42,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  riceHighlight: {
    width: 48,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
  },
  thaliBowls: {
    flexDirection: 'row',
    gap: 14,
  },
  katori: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#E2E8F0',
    padding: 5,
  },
  dalFill: {
    flex: 1,
    borderRadius: 25,
    backgroundColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  garnishDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#15803D',
  },
  vegFill: {
    flex: 1,
    borderRadius: 25,
    backgroundColor: '#15803D',
    position: 'relative',
  },
  vegBit: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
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
  restorePill: {
    marginTop: Spacing.two,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  restoreText: {
    fontSize: 13,
    fontWeight: '700',
  },
  sourceRow: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  sourceButton: {
    flex: 1,
    minHeight: 62,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  sourceIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  pressed: {
    opacity: 0.78,
  },
});
