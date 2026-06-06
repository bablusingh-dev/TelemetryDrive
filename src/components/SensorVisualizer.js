import React, { useEffect, useState, useRef } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Svg, { Path, Line } from 'react-native-svg';
import { theme } from '../styles/theme';

export function SensorVisualizer({ liveTelemetry, width = 320, height = 120, maxHistory = 40 }) {
  const [history, setHistory] = useState([]);
  
  // Use a ref to accumulate values without causing lag
  const historyRef = useRef([]);

  useEffect(() => {
    if (!liveTelemetry) return;
    
    // Add new data point
    historyRef.current.push({
      aLong: liveTelemetry.aLong || 0,
      aLat: liveTelemetry.aLat || 0
    });

    // Keep length within limit
    if (historyRef.current.length > maxHistory) {
      historyRef.current.shift();
    }

    // Force update state
    setHistory([...historyRef.current]);
  }, [liveTelemetry, maxHistory]);

  // Generate SVG path for a metric
  const getSvgPath = (key, color) => {
    if (history.length < 2) return '';

    const step = width / (maxHistory - 1);
    const midY = height / 2;
    // Scale factor: assume G values are usually between -1.0G and +1.0G.
    // Map -1.0G to height and +1.0G to 0.
    const scale = height / 2.0; 

    return history
      .map((point, index) => {
        const x = index * step;
        const val = point[key];
        // Clamp value between -1.0G and +1.0G
        const clampedVal = Math.max(-1.0, Math.min(1.0, val));
        // Calculate Y position
        const y = midY - clampedVal * scale;
        
        return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const longPath = getSvgPath('aLong');
  const latPath = getSvgPath('aLat');

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Real-time G-Forces</Text>
        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: theme.colors.primary }]} />
            <Text style={styles.legendText}>Longitudinal (Brake/Accel)</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: theme.colors.warning }]} />
            <Text style={styles.legendText}>Lateral (Steer/Turn)</Text>
          </View>
        </View>
      </View>

      <View style={[styles.chartContainer, { width, height }]}>
        <Svg width={width} height={height}>
          {/* Zero G Center Line */}
          <Line
            x1="0"
            y1={height / 2}
            x2={width}
            y2={height / 2}
            stroke={theme.colors.border}
            strokeWidth="1"
            strokeDasharray="4,4"
          />
          {/* +0.5G Grid Line */}
          <Line
            x1="0"
            y1={height / 4}
            x2={width}
            y2={height / 4}
            stroke={theme.colors.border}
            strokeWidth="0.5"
            strokeDasharray="2,4"
            opacity={0.5}
          />
          {/* -0.5G Grid Line */}
          <Line
            x1="0"
            y1={(height * 3) / 4}
            x2={width}
            y2={(height * 3) / 4}
            stroke={theme.colors.border}
            strokeWidth="0.5"
            strokeDasharray="2,4"
            opacity={0.5}
          />

          {/* Longitudinal Force Line (Blue) */}
          {longPath ? (
            <Path
              d={longPath}
              fill="none"
              stroke={theme.colors.primary}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Lateral Force Line (Yellow/Orange) */}
          {latPath ? (
            <Path
              d={latPath}
              fill="none"
              stroke={theme.colors.warning}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    marginBottom: theme.spacing.sm,
    alignItems: 'center',
  },
  title: {
    color: theme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  legend: {
    flexDirection: 'column',
    alignItems: 'flex-end',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  legendText: {
    color: theme.colors.textSecondary,
    fontSize: 10,
    fontWeight: '500',
  },
  chartContainer: {
    overflow: 'hidden',
    backgroundColor: '#0F172A', // Slightly darker slate for chart well
    borderRadius: theme.borderRadius.sm,
    paddingVertical: 2,
  },
});
