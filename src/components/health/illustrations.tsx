import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { Glyph } from '@/components/dashboard/controls';
import { useTheme } from '@/hooks/use-theme';

type Kind = 'records' | 'details' | 'trends';

export function HealthIllustration({ kind }: { kind: Kind }) {
  const theme = useTheme();

  return (
    <View style={styles.container}>
      <View style={[styles.backdrop, { backgroundColor: theme.tile }]} />
      {[false, true].map((right) => (
        <Image
          key={String(right)}
          source={require('@/assets/images/dashboard/leaves.png')}
          style={[
            styles.leaf,
            {
              left: right ? 156 : 0,
              transform: [{ scaleX: right ? 1 : -1 }],
            },
          ]}
        />
      ))}

      {kind === 'records' && (
        <View style={[styles.clipboard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <View style={[styles.clipTop, { backgroundColor: theme.accent }]} />
          <View style={[styles.crossBadge, { backgroundColor: theme.tile }]}>
            <Glyph ios="cross.fill" icon="add" size={20} color={theme.accent} />
          </View>
          <View style={styles.lines}>
            <View style={[styles.lineLong, { backgroundColor: theme.divider }]} />
            <View style={[styles.lineShort, { backgroundColor: theme.divider }]} />
          </View>
        </View>
      )}

      {kind === 'details' && (
        <View style={styles.testTubeWrap}>
          <View style={[styles.tubeCap, { backgroundColor: theme.accent }]} />
          <View style={[styles.tubeBody, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={[styles.tubeLiquid, { backgroundColor: theme.error }]} />
          </View>
          <View style={[styles.dropletBadge, { backgroundColor: theme.card, borderColor: theme.divider }]}>
            <Glyph ios="drop.fill" icon="water_drop" size={16} color={theme.error} />
          </View>
        </View>
      )}

      {kind === 'trends' && (
        <View style={[styles.chartCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <View style={styles.bars}>
            <View style={[styles.bar, { height: 18, backgroundColor: theme.tile }]} />
            <View style={[styles.bar, { height: 28, backgroundColor: theme.accent + '88' }]} />
            <View style={[styles.bar, { height: 38, backgroundColor: theme.accent }]} />
          </View>
          <View style={[styles.chartBaseline, { backgroundColor: theme.divider }]} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 232,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  backdrop: {
    position: 'absolute',
    bottom: 2,
    width: '100%',
    height: 50,
    borderRadius: 30,
  },
  leaf: {
    position: 'absolute',
    bottom: 0,
    width: 76,
    height: 68,
  },
  clipboard: {
    width: 66,
    height: 76,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    paddingTop: 12,
    gap: 8,
  },
  clipTop: {
    position: 'absolute',
    top: -5,
    width: 28,
    height: 10,
    borderRadius: 5,
  },
  crossBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lines: {
    width: '70%',
    gap: 4,
  },
  lineLong: {
    height: 4,
    borderRadius: 2,
    width: '100%',
  },
  lineShort: {
    height: 4,
    borderRadius: 2,
    width: '68%',
  },
  testTubeWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 68,
    height: 78,
  },
  tubeCap: {
    width: 26,
    height: 8,
    borderRadius: 4,
    marginBottom: -2,
    zIndex: 1,
  },
  tubeBody: {
    width: 24,
    height: 62,
    borderRadius: 12,
    borderWidth: 2,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  tubeLiquid: {
    width: '100%',
    height: '52%',
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  dropletBadge: {
    position: 'absolute',
    right: 2,
    bottom: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chartCard: {
    width: 82,
    height: 66,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'flex-end',
    gap: 4,
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 6,
  },
  bar: {
    flex: 1,
    borderRadius: 4,
  },
  chartBaseline: {
    height: 3,
    borderRadius: 2,
    width: '100%',
  },
});
