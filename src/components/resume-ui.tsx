import { Image } from 'expo-image';
import { router } from 'expo-router';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Typography } from '@/constants/theme';

const teal = '#0D9488';
const ink = '#0F172A';
const muted = '#64748B';

export function ResumePage({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return <View style={styles.page}>{children}{footer}</View>;
}

export function ResumeTopBar({ backToDashboard = false }: { backToDashboard?: boolean }) {
  return (
    <View style={styles.topBar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Go back" hitSlop={12}
        onPress={() => (backToDashboard ? router.replace('/dashboard') : router.back())} style={styles.backButton}>
        <Text style={styles.backArrow}>←</Text>
      </Pressable>
      <View style={styles.brand}>
        <Image source={require('@/assets/images/elivo.png')} style={styles.brandMark} />
        <Text style={styles.wordmark}>Elivo</Text>
      </View>
      <View style={styles.backButton} />
    </View>
  );
}

export function ResumeIntro({ title, subtitle }: { title: string; subtitle: string }) {
  return <View style={styles.intro}><Text accessibilityRole="header" style={styles.title}>{title}</Text><Text style={styles.subtitle}>{subtitle}</Text></View>;
}

export function ResumeIllustration({ kind }: { kind: 'document' | 'checklist' }) {
  const checklist = kind === 'checklist';
  return (
    <View style={styles.illustration} accessibilityElementsHidden>
      <View style={[styles.leaf, styles.leafOne]} /><View style={[styles.leaf, styles.leafTwo]} /><View style={[styles.leaf, styles.leafThree]} />
      <View style={styles.artCard}>
        {checklist ? <>
          <View style={styles.clip} /><View style={styles.artTitleLine} />
          {[0, 1, 2].map((item) => <View key={item} style={styles.checkRow}><View style={styles.artCheck}><Text style={styles.checkGlyph}>✓</Text></View><View style={[styles.artTextLine, item === 1 && styles.artTextShort]} /></View>)}
        </> : <>
          <View style={styles.docHead}><View style={styles.docAvatar}><Text style={styles.avatarFace}>●</Text></View><View style={styles.docLines}><View style={styles.docLineStrong} /><View style={styles.docLine} /></View></View>
          <View style={styles.docDivider} />{[0, 1, 2].map((item) => <View key={item} style={[styles.docLineWide, item === 2 && styles.docLineShort]} />)}
        </>}
      </View>
      <View style={styles.artBadge}>{checklist ? <Text style={styles.badgeCheck}>✓</Text> : <Text style={styles.badgePerson}>●</Text>}</View>
    </View>
  );
}

export function CategoryIcon({ icon, size = 38 }: { icon: string; size?: number }) {
  return <View style={[styles.categoryIcon, { width: size, height: size, borderRadius: Math.round(size * 0.3) }]}><Text style={[styles.categoryGlyph, icon === '</>' && { fontSize: 12 }]}>{icon}</Text></View>;
}

export function CheckMark({ checked, onPress }: { checked: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={checked ? 'Included in resume' : 'Not included in resume'} onPress={onPress} style={[styles.checkbox, checked ? styles.checkboxOn : styles.checkboxOff]}>{checked && <Text style={styles.checkGlyph}>✓</Text>}</Pressable>;
}

export const resumeColors = { teal, ink, muted };

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F8FAFC' },
  topBar: { height: 54, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { width: 42, height: 42, alignItems: 'flex-start', justifyContent: 'center' },
  backArrow: { color: ink, fontSize: 27, lineHeight: 32, fontWeight: '400' },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  brandMark: { width: 29, height: 29 }, wordmark: { color: ink, fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.6 },
  intro: { alignItems: 'center', paddingHorizontal: 24, marginTop: 2 },
  title: { ...Typography.heading, color: ink, fontSize: 24, lineHeight: 30, textAlign: 'center', letterSpacing: -0.6 },
  subtitle: { ...Typography.caption, color: muted, textAlign: 'center', marginTop: 5, fontSize: 14, lineHeight: 20, maxWidth: 310 },
  illustration: { height: 158, alignItems: 'center', justifyContent: 'center', marginTop: 6, marginBottom: 5 },
  artCard: { width: 160, height: 130, backgroundColor: '#E7F5F5', borderColor: '#C7E8E6', borderWidth: 1, borderRadius: 17, padding: 17, transform: [{ rotate: '-3deg' }], justifyContent: 'center', gap: 9 },
  leaf: { position: 'absolute', backgroundColor: '#BCE6D8', borderRadius: 20, width: 19, height: 38, opacity: 0.8 },
  leafOne: { left: '24%', top: 40, transform: [{ rotate: '-38deg' }] }, leafTwo: { left: '29%', top: 82, width: 15, height: 30, transform: [{ rotate: '42deg' }] },
  leafThree: { right: '24%', top: 52, width: 16, height: 32, backgroundColor: '#D0EDE3', transform: [{ rotate: '35deg' }] },
  artBadge: { position: 'absolute', right: '25%', bottom: 5, width: 43, height: 43, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 4, borderColor: '#D9F0EC', alignItems: 'center', justifyContent: 'center' },
  badgeCheck: { color: teal, fontSize: 22, fontWeight: '800' }, badgePerson: { color: '#78BEB5', fontSize: 21 },
  docHead: { flexDirection: 'row', alignItems: 'center', gap: 10 }, docAvatar: { width: 31, height: 31, borderRadius: 16, backgroundColor: '#B9E5E0', justifyContent: 'center', alignItems: 'center' },
  avatarFace: { fontSize: 12, color: '#4C9D95' }, docLines: { flex: 1, gap: 6 }, docLineStrong: { height: 7, width: '74%', borderRadius: 4, backgroundColor: '#72BEB5' },
  docLine: { height: 5, width: '56%', borderRadius: 3, backgroundColor: '#B6DCD8' }, docDivider: { height: 1, backgroundColor: '#CBE3E0', marginVertical: 1 },
  docLineWide: { height: 5, width: '100%', backgroundColor: '#C3DFDC', borderRadius: 3 }, docLineShort: { width: '65%' },
  artTitleLine: { width: 80, height: 7, borderRadius: 4, backgroundColor: '#77BDB5', alignSelf: 'center', marginBottom: 5 },
  clip: { position: 'absolute', width: 37, height: 10, borderRadius: 6, backgroundColor: '#8CCFC3', alignSelf: 'center', top: -4, zIndex: 1 },
  checkRow: { flexDirection: 'row', gap: 11, alignItems: 'center' }, artCheck: { width: 19, height: 19, borderRadius: 6, backgroundColor: teal, alignItems: 'center', justifyContent: 'center' },
  checkGlyph: { color: '#FFFFFF', fontSize: 13, fontWeight: '800', lineHeight: 16 }, artTextLine: { height: 6, backgroundColor: '#BDDCD8', borderRadius: 3, flex: 1 }, artTextShort: { flex: 0, width: '64%' },
  categoryIcon: { backgroundColor: '#E2F5F2', alignItems: 'center', justifyContent: 'center' }, categoryGlyph: { color: teal, fontWeight: '800', fontSize: 18 },
  checkbox: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' }, checkboxOn: { borderColor: teal, backgroundColor: teal }, checkboxOff: { borderColor: '#CBD5E1', backgroundColor: '#FFFFFF' },
});
