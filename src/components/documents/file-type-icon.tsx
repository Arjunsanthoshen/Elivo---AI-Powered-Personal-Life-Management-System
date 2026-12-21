import { View } from 'react-native';
import { Glyph } from '@/components/dashboard/controls';
import { ThemedText } from '@/components/themed-text';
import { useAppearance } from '@/hooks/use-theme';
import { fileType } from './file-type';

const designs = {
  pdf: { ios: 'doc.fill', icon: 'picture_as_pdf', light: ['#A92534', '#FDEBEC'], dark: ['#FFADB5', '#492632'] },
  word: { ios: 'doc.richtext.fill', icon: 'article', light: ['#195CA8', '#E6F0FF'], dark: ['#A6CBFF', '#223E63'] },
  excel: { ios: 'tablecells.fill', icon: 'table_chart', light: ['#16704A', '#E2F5EB'], dark: ['#8FE0B0', '#204638'] },
  powerpoint: { ios: 'rectangle.on.rectangle', icon: 'slideshow', light: ['#A64C17', '#FFF0E1'], dark: ['#FFC198', '#503626'] },
  image: { ios: 'photo.fill', icon: 'image', light: ['#7441AC', '#F1E8FC'], dark: ['#D9B9FF', '#402D59'] },
  text: { ios: 'doc.plaintext', icon: 'subject', light: ['#526172', '#EDF1F5'], dark: ['#C6D2E0', '#354358'] },
  unknown: { ios: 'doc', icon: 'draft', light: ['#526172', '#EDF1F5'], dark: ['#C6D2E0', '#354358'] },
} as const;

export function FileTypeIcon({ mimeType, name, storagePath, size = 48 }: {
  mimeType?: string | null;
  name?: string;
  storagePath?: string;
  size?: number;
}) {
  const { scheme } = useAppearance();
  const { kind, label } = fileType(mimeType, name, storagePath);
  const design = designs[kind];
  const [foreground, backgroundColor] = design[scheme];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 4, backgroundColor, alignItems: 'center', justifyContent: 'center', gap: 1 }}>
      <Glyph ios={design.ios} icon={design.icon} size={size * 0.49} color={foreground} />
      <ThemedText allowFontScaling={false} style={{ color: foreground, fontSize: size * 0.21, lineHeight: size * 0.25, fontWeight: '800' }}>{label}</ThemedText>
    </View>
  );
}
