import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import type { Biomarker } from '@/components/health/data';
import { ThemedText } from '@/components/themed-text';
import { Spacing, Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';

const CHART_HEIGHT = 184;
const AREA_SLICES = 48;

function formatTick(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function TrendChartCard({ biomarker }: { biomarker: Biomarker }) {
  const theme = useTheme();
  const card = useCardStyle();
  const [plotWidth, setPlotWidth] = useState(0);

  const ticks: number[] = [];
  for (let v = biomarker.yMax; v >= biomarker.yMin - 0.0001; v -= biomarker.yStep) {
    ticks.push(Number(v.toFixed(2)));
  }

  const range = biomarker.yMax - biomarker.yMin || 1;
  const sidePadding = 26;
  const usableWidth = Math.max(plotWidth - sidePadding * 2, 1);

  const coords = biomarker.series.map((point, index) => {
    const xRatio = biomarker.series.length > 1 ? index / (biomarker.series.length - 1) : 0.5;
    const yRatio = (point.value - biomarker.yMin) / range;
    const clamped = Math.max(0, Math.min(1, yRatio));
    return {
      ...point,
      x: sidePadding + xRatio * usableWidth,
      y: CHART_HEIGHT - clamped * CHART_HEIGHT,
    };
  });

  function interpolateY(x: number) {
    if (coords.length === 0) return CHART_HEIGHT;
    if (x <= coords[0].x) return coords[0].y;
    if (x >= coords[coords.length - 1].x) return coords[coords.length - 1].y;
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];
      if (x >= a.x && x <= b.x) {
        const t = (x - a.x) / (b.x - a.x || 1);
        return a.y + t * (b.y - a.y);
      }
    }
    return coords[coords.length - 1].y;
  }

  const areaFillStyle =
    Platform.OS === 'web'
      ? { backgroundImage: `linear-gradient(180deg, ${theme.accent}38, ${theme.accent}03)` }
      : { experimental_backgroundImage: `linear-gradient(180deg, ${theme.accent}38, ${theme.accent}03)` };

  return (
    <View style={[card, styles.card]}>
      <View style={styles.headerRow}>
        <ThemedText style={Typography.heading}>{biomarker.name} Trend</ThemedText>
        <View style={[styles.unitPill, { backgroundColor: theme.tile }]}>
          <ThemedText themeColor="accent" style={styles.unitText}>
            {biomarker.unit}
          </ThemedText>
        </View>
      </View>

      <View style={styles.chartBody}>
        <View style={styles.yAxisTitleWrap}>
          <Text numberOfLines={1} style={[styles.yAxisTitle, { color: theme.textSecondary }]}>
            {biomarker.name} ({biomarker.unit})
          </Text>
        </View>

        <View style={styles.yLabels}>
          {ticks.map((tick) => (
            <ThemedText key={tick} themeColor="textSecondary" style={styles.tickText}>
              {formatTick(tick)}
            </ThemedText>
          ))}
        </View>

        <View style={styles.plotColumn}>
          <View
            style={styles.plotArea}
            onLayout={(event) => setPlotWidth(event.nativeEvent.layout.width)}>
            {/* Horizontal gridlines */}
            {ticks.map((tick, idx) => {
              const top = (idx / Math.max(ticks.length - 1, 1)) * CHART_HEIGHT;
              return (
                <View
                  key={tick}
                  style={[styles.gridLine, { top, backgroundColor: theme.divider }]}
                />
              );
            })}

            {/* Soft vertical teal area fill */}
            {plotWidth > 0 &&
              Array.from({ length: AREA_SLICES }).map((_, index) => {
                const startX = coords[0]?.x ?? sidePadding;
                const endX = coords[coords.length - 1]?.x ?? plotWidth - sidePadding;
                const span = Math.max(endX - startX, 1);
                const sliceWidth = span / AREA_SLICES;
                const centerX = startX + (index + 0.5) * sliceWidth;
                const topY = interpolateY(centerX);
                const height = Math.max(CHART_HEIGHT - topY, 0);
                return (
                  <View
                    key={index}
                    style={[
                      styles.areaSlice,
                      areaFillStyle,
                      {
                        left: startX + index * sliceWidth,
                        width: sliceWidth + 0.8,
                        top: topY,
                        height,
                      },
                    ]}
                  />
                );
              })}

            {/* Line segments */}
            {plotWidth > 0 &&
              coords.slice(0, -1).map((point, index) => {
                const next = coords[index + 1];
                const dx = next.x - point.x;
                const dy = next.y - point.y;
                const length = Math.hypot(dx, dy);
                const angle = Math.atan2(dy, dx);
                const midX = (point.x + next.x) / 2;
                const midY = (point.y + next.y) / 2;
                return (
                  <View
                    key={point.date}
                    style={[
                      styles.segment,
                      {
                        width: length,
                        left: midX - length / 2,
                        top: midY - 1.5,
                        backgroundColor: theme.accent,
                        transform: [{ rotate: `${angle}rad` }],
                      },
                    ]}
                  />
                );
              })}

            {/* Hollow white-centered circular markers + floating pill value badges */}
            {plotWidth > 0 &&
              coords.map((point) => (
                <View key={point.date} style={styles.markerGroup}>
                  <View
                    style={[
                      styles.valuePill,
                      {
                        left: point.x - 24,
                        top: Math.max(point.y - 34, 0),
                        backgroundColor: theme.tile,
                        borderColor: theme.accent + '40',
                      },
                    ]}>
                    <Text style={[styles.valuePillText, { color: theme.accent }]}>
                      {formatTick(point.value)}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.dot,
                      {
                        left: point.x - 6,
                        top: point.y - 6,
                        backgroundColor: theme.card,
                        borderColor: theme.accent,
                      },
                    ]}
                  />
                </View>
              ))}
          </View>

          <View style={styles.xAxisRow}>
            {biomarker.series.map((point) => (
              <ThemedText
                key={point.date}
                themeColor="textSecondary"
                numberOfLines={1}
                style={styles.xLabel}>
                {point.date}
              </ThemedText>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  unitPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  unitText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chartBody: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingTop: 10,
  },
  yAxisTitleWrap: {
    width: 18,
    height: CHART_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  yAxisTitle: {
    width: CHART_HEIGHT,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '600',
    transform: [{ rotate: '-90deg' }],
  },
  yLabels: {
    width: 34,
    height: CHART_HEIGHT,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingRight: 6,
  },
  tickText: {
    fontSize: 11,
    lineHeight: 13,
  },
  plotColumn: {
    flex: 1,
    minWidth: 0,
  },
  plotArea: {
    height: CHART_HEIGHT,
    position: 'relative',
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    opacity: 0.7,
  },
  areaSlice: {
    position: 'absolute',
  },
  segment: {
    position: 'absolute',
    height: 3,
    borderRadius: 2,
  },
  markerGroup: {
    position: 'absolute',
    inset: 0,
  },
  dot: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 3,
  },
  valuePill: {
    position: 'absolute',
    width: 48,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
  },
  valuePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  xAxisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingHorizontal: 2,
    gap: 4,
  },
  xLabel: {
    fontSize: 11,
    textAlign: 'center',
    flexShrink: 1,
  },
});
