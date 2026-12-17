import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { Glyph } from '@/components/dashboard/controls';
import { useTheme } from '@/hooks/use-theme';

type Kind = 'clipboard' | 'insights';

export function LifestyleIllustration({ kind }: { kind: Kind }) {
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

      {kind === 'clipboard' && (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <View style={[styles.clipTop, { backgroundColor: theme.accent }]} />
          {[0, 1, 2].map((row) => (
            <View key={row} style={styles.checkRow}>
              <View style={[styles.checkDot, { backgroundColor: theme.tile }]}>
                <Glyph ios="checkmark" icon="check" size={10} color={theme.accent} />
              </View>
              <View style={[styles.checkLine, { backgroundColor: theme.divider }]} />
            </View>
          ))}
        </View>
      )}

      {kind === 'insights' && (
        <View style={[styles.chartCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <View style={styles.bars}>
            <View style={[styles.bar, { height: 16, backgroundColor: theme.tile }]} />
            <View style={[styles.bar, { height: 26, backgroundColor: theme.accent + '88' }]} />
            <View style={[styles.bar, { height: 38, backgroundColor: theme.accent }]} />
          </View>
          <View style={[styles.arrowBadge, { backgroundColor: theme.summary, borderColor: theme.accent + '40' }]}>
            <Glyph ios="arrow.up.right" icon="trending_up" size={14} color={theme.accent} />
          </View>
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
  card: {
    width: 68,
    height: 76,
    borderRadius: 14,
    borderWidth: 1,
    paddingTop: 14,
    paddingHorizontal: 10,
    gap: 7,
    alignItems: 'center',
  },
  clipTop: {
    position: 'absolute',
    top: -5,
    width: 28,
    height: 10,
    borderRadius: 5,
  },
  checkRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  checkDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkLine: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  chartCard: {
    width: 84,
    height: 66,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'flex-end',
    position: 'relative',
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
  arrowBadge: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
