import { Image } from 'expo-image';
import { router } from 'expo-router';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function useResumePalette() {
  const theme = useTheme();
  return {
    accent: theme.accent,
    teal: theme.accent,
    ink: theme.text,
    muted: theme.textSecondary,
    background: theme.background,
    card: theme.card,
    border: theme.border,
    divider: theme.divider,
    surface: theme.backgroundElement,
    tile: theme.tile,
    scrim: theme.scrim,
  };
}

export function ResumePage({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const theme = useTheme();
  return <View style={[styles.page, { backgroundColor: theme.background }]}>{children}{footer}</View>;
}

export function ResumeTopBar({
  backToDashboard = false,
  rightChip,
}: {
  backToDashboard?: boolean;
  rightChip?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.topBar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        hitSlop={12}
        onPress={() => (backToDashboard ? router.replace('/dashboard') : router.back())}
        style={styles.backButton}>
        <Text style={[styles.backArrow, { color: theme.text }]}>{String.fromCharCode(8592)}</Text>
      </Pressable>
      <View style={styles.brand}>
        <Image source={require('@/assets/images/elivo.png')} style={styles.brandMark} />
        <Text style={[styles.wordmark, { color: theme.text }]}>Elivo</Text>
      </View>
      <View style={styles.rightSlot}>{rightChip}</View>
    </View>
  );
}

export function ResumeIntro({ title, subtitle }: { title: string; subtitle: string }) {
  const theme = useTheme();
  return <View style={styles.intro}>
    <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
    <Text style={[styles.subtitle, { color: theme.textSecondary }]}>{subtitle}</Text>
  </View>;
}

export function ResumeIllustration({ kind }: { kind: 'document' | 'checklist' }) {
  const theme = useTheme();
  const checklist = kind === 'checklist';
  return (
    <View style={styles.illustration} accessibilityElementsHidden>
      <View style={[styles.leaf, styles.leafOne, { backgroundColor: theme.tile }]} />
      <View style={[styles.leaf, styles.leafTwo, { backgroundColor: theme.tile }]} />
      <View style={[styles.leaf, styles.leafThree, { backgroundColor: theme.backgroundElement }]} />
      <View style={[styles.artCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
        {checklist ? <>
          <View style={[styles.clip, { backgroundColor: theme.accent }]} />
          <View style={[styles.artTitleLine, { backgroundColor: theme.accent }]} />
          {[0, 1, 2].map((item) => <View key={item} style={styles.checkRow}>
            <View style={[styles.artCheck, { backgroundColor: theme.accent }]}><Text style={styles.checkGlyph}>{String.fromCharCode(10003)}</Text></View>
            <View style={[styles.artTextLine, { backgroundColor: theme.divider }, item === 1 && styles.artTextShort]} />
          </View>)}
        </> : <>
          <View style={styles.docHead}>
            <View style={[styles.docAvatar, { backgroundColor: theme.tile }]}><Text style={[styles.avatarFace, { color: theme.accent }]}>A</Text></View>
            <View style={styles.docLines}>
              <View style={[styles.docLineStrong, { backgroundColor: theme.accent }]} />
              <View style={[styles.docLine, { backgroundColor: theme.divider }]} />
            </View>
          </View>
          <View style={[styles.docDivider, { backgroundColor: theme.divider }]} />
          {[0, 1, 2].map((item) => <View key={item} style={[styles.docLineWide, { backgroundColor: theme.divider }, item === 2 && styles.docLineShort]} />)}
        </>}
      </View>
      <View style={[styles.artBadge, { backgroundColor: theme.card, borderColor: theme.divider }]}>
        {checklist ? <Text style={[styles.badgeCheck, { color: theme.accent }]}>{String.fromCharCode(10003)}</Text> : <Text style={[styles.badgePerson, { color: theme.accent }]}>A</Text>}
      </View>
    </View>
  );
}

export function CategoryIcon({ icon, size = 38, light = false }: { icon: string; size?: number; light?: boolean }) {
  const theme = useTheme();
  const accent = light ? '#0D9488' : theme.accent;
  const tile = light ? '#E2F5F2' : theme.tile;
  return <View style={[styles.categoryIcon, { width: size, height: size, borderRadius: Math.round(size * 0.3), backgroundColor: tile }]}>
    <Text style={[styles.categoryGlyph, { color: accent }, icon === '</>' && { fontSize: 12 }]}>{icon}</Text>
  </View>;
}

export function CheckMark({ checked, onPress }: { checked: boolean; onPress: () => void }) {
  const theme = useTheme();
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={checked ? 'Included in resume' : 'Not included in resume'} onPress={onPress}
    style={[styles.checkbox, checked ? { borderColor: theme.accent, backgroundColor: theme.accent } : { borderColor: theme.border, backgroundColor: theme.card }]}>
    {checked && <Text style={styles.checkGlyph}>{String.fromCharCode(10003)}</Text>}
  </Pressable>;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  topBar: { height: 54, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { minWidth: 42, height: 42, alignItems: 'flex-start', justifyContent: 'center' },
  rightSlot: { minWidth: 42, height: 42, alignItems: 'flex-end', justifyContent: 'center' },
  backArrow: { fontSize: 27, lineHeight: 32, fontWeight: '400' },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  brandMark: { width: 29, height: 29 }, wordmark: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.6 },
  intro: { alignItems: 'center', paddingHorizontal: 24, marginTop: 2 },
  title: { ...Typography.heading, fontSize: 24, lineHeight: 30, textAlign: 'center', letterSpacing: -0.6 },
  subtitle: { ...Typography.caption, textAlign: 'center', marginTop: 5, fontSize: 14, lineHeight: 20, maxWidth: 310 },
  illustration: { height: 158, alignItems: 'center', justifyContent: 'center', marginTop: 6, marginBottom: 5 },
  artCard: { width: 160, height: 130, borderWidth: 1, borderRadius: 17, padding: 17, transform: [{ rotate: '-3deg' }], justifyContent: 'center', gap: 9 },
  leaf: { position: 'absolute', borderRadius: 20, width: 19, height: 38, opacity: 0.8 },
  leafOne: { left: '24%', top: 40, transform: [{ rotate: '-38deg' }] }, leafTwo: { left: '29%', top: 82, width: 15, height: 30, transform: [{ rotate: '42deg' }] },
  leafThree: { right: '24%', top: 52, width: 16, height: 32, transform: [{ rotate: '35deg' }] },
  artBadge: { position: 'absolute', right: '25%', bottom: 5, width: 43, height: 43, borderRadius: 22, borderWidth: 4, alignItems: 'center', justifyContent: 'center' },
  badgeCheck: { fontSize: 22, fontWeight: '800' }, badgePerson: { fontSize: 20, fontWeight: '700' },
  docHead: { flexDirection: 'row', alignItems: 'center', gap: 10 }, docAvatar: { width: 31, height: 31, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  avatarFace: { fontSize: 13, fontWeight: '700' }, docLines: { flex: 1, gap: 6 }, docLineStrong: { height: 7, width: '74%', borderRadius: 4 },
  docLine: { height: 5, width: '56%', borderRadius: 3 }, docDivider: { height: 1, marginVertical: 1 },
  docLineWide: { height: 5, width: '100%', borderRadius: 3 }, docLineShort: { width: '65%' },
  artTitleLine: { width: 80, height: 7, borderRadius: 4, alignSelf: 'center', marginBottom: 5 },
  clip: { position: 'absolute', width: 37, height: 10, borderRadius: 6, alignSelf: 'center', top: -4, zIndex: 1 },
  checkRow: { flexDirection: 'row', gap: 11, alignItems: 'center' }, artCheck: { width: 19, height: 19, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  checkGlyph: { color: '#FFFFFF', fontSize: 13, fontWeight: '800', lineHeight: 16 }, artTextLine: { height: 6, borderRadius: 3, flex: 1 }, artTextShort: { flex: 0, width: '64%' },
  categoryIcon: { alignItems: 'center', justifyContent: 'center' }, categoryGlyph: { fontWeight: '800', fontSize: 18 },
  checkbox: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
