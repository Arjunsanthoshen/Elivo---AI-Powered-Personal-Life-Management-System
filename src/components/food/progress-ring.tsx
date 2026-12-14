import { StyleSheet, View } from 'react-native';

import { Glyph } from '@/components/dashboard/controls';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  progress: number; // 0 to 1
  size?: number;
  strokeWidth?: number;
};

export function ProgressRing({ progress, size = 68, strokeWidth = 7 }: Props) {
  const theme = useTheme();
  const clamped = Math.max(0, Math.min(1, progress));
  const deg = clamped * 360;
  const half = size / 2;

  const rightRotate = Math.min(deg, 180);
  const leftRotate = Math.max(deg - 180, 0);

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      {/* Background track */}
      <View
        style={[
          styles.track,
          {
            width: size,
            height: size,
            borderRadius: half,
            borderWidth: strokeWidth,
            borderColor: theme.card,
          },
        ]}
      />

      {/* Right half (0° - 180°) */}
      <View style={[styles.halfClip, { width: half, height: size, left: half }]}>
        <View
          style={[
            styles.halfCircle,
            {
              width: size,
              height: size,
              left: -half,
              transform: [{ rotate: `${rightRotate - 180}deg` }],
            },
          ]}>
          <View
            style={[
              styles.arcHalf,
              {
                width: half,
                height: size,
                left: half,
                borderTopRightRadius: half,
                borderBottomRightRadius: half,
                borderWidth: strokeWidth,
                borderLeftWidth: 0,
                borderColor: theme.accent,
              },
            ]}
          />
        </View>
      </View>

      {/* Left half (180° - 360°) */}
      {deg > 180 && (
        <View style={[styles.halfClip, { width: half, height: size, left: 0 }]}>
          <View
            style={[
              styles.halfCircle,
              {
                width: size,
                height: size,
                left: 0,
                transform: [{ rotate: `${leftRotate - 180}deg` }],
              },
            ]}>
            <View
              style={[
                styles.arcHalf,
                {
                  width: half,
                  height: size,
                  left: 0,
                  borderTopLeftRadius: half,
                  borderBottomLeftRadius: half,
                  borderWidth: strokeWidth,
                  borderRightWidth: 0,
                  borderColor: theme.accent,
                },
              ]}
            />
          </View>
        </View>
      )}

      {/* Center icon */}
      <View
        style={[
          styles.center,
          {
            width: size - strokeWidth * 2 - 4,
            height: size - strokeWidth * 2 - 4,
            borderRadius: half,
            backgroundColor: theme.card,
          },
        ]}>
        <Glyph ios="fork.knife" icon="restaurant" size={20} color={theme.accent} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  track: {
    position: 'absolute',
  },
  halfClip: {
    position: 'absolute',
    top: 0,
    overflow: 'hidden',
  },
  halfCircle: {
    position: 'absolute',
    top: 0,
  },
  arcHalf: {
    position: 'absolute',
    top: 0,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
