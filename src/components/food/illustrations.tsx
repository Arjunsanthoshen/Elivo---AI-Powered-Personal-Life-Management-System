import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { Glyph } from '@/components/dashboard/controls';
import { useTheme } from '@/hooks/use-theme';

type Kind = 'camera' | 'bowl' | 'calendar';

export function FoodIllustration({ kind }: { kind: Kind }) {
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

      {kind === 'camera' && (
        <View style={[styles.badgeCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <View style={[styles.iconCircle, { backgroundColor: theme.tile }]}>
            <Glyph ios="camera.fill" icon="photo_camera" size={28} color={theme.accent} />
          </View>
        </View>
      )}

      {kind === 'bowl' && (
        <View style={[styles.badgeCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <View style={styles.steamRow}>
            <View style={[styles.steamLine, { backgroundColor: theme.accent + '70' }]} />
            <View style={[styles.steamLine, styles.steamTall, { backgroundColor: theme.accent }]} />
            <View style={[styles.steamLine, { backgroundColor: theme.accent + '70' }]} />
          </View>
          <View style={[styles.bowlBody, { backgroundColor: theme.tile, borderColor: theme.accent }]}>
            <Glyph ios="fork.knife" icon="restaurant" size={20} color={theme.accent} />
          </View>
        </View>
      )}

      {kind === 'calendar' && (
        <View style={[styles.badgeCard, { backgroundColor: theme.card, borderColor: theme.divider }]}>
          <View style={[styles.calTop, { backgroundColor: theme.accent }]} />
          <View style={styles.calBody}>
            <Glyph ios="calendar" icon="calendar_today" size={24} color={theme.accent} />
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
  badgeCard: {
    width: 74,
    height: 68,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  steamRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
    marginBottom: 4,
  },
  steamLine: {
    width: 3,
    height: 8,
    borderRadius: 2,
  },
  steamTall: {
    height: 12,
  },
  bowlBody: {
    width: 48,
    height: 28,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 14,
  },
  calBody: {
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
