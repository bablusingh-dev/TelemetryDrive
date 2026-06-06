import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { theme } from '../styles/theme';

export function SafetyGauge({ score = 100, size = 200, strokeWidth = 16, subtitle = "Safety Score" }) {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (score / 100) * circumference;

  // Determine dynamic color based on score
  let strokeColor = theme.colors.success;
  let gradientStops = { start: theme.colors.success, end: '#34D399' };
  let statusText = 'Excellent';

  if (score < 70) {
    strokeColor = theme.colors.danger;
    gradientStops = { start: theme.colors.danger, end: '#F87171' };
    statusText = 'High Risk';
  } else if (score < 85) {
    strokeColor = theme.colors.warning;
    gradientStops = { start: theme.colors.warning, end: '#FBBF24' };
    statusText = 'Moderate';
  } else if (score < 95) {
    strokeColor = theme.colors.primary;
    gradientStops = { start: theme.colors.primary, end: '#60A5FA' };
    statusText = 'Good';
  }

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <Svg width={size} height={size} style={styles.svg}>
        <Defs>
          <LinearGradient id="gaugeGradient" x1="0%" y1="100%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor={gradientStops.start} />
            <Stop offset="100%" stopColor={gradientStops.end} />
          </LinearGradient>
        </Defs>

        {/* Track circle (background) */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={theme.colors.border}
          strokeWidth={strokeWidth}
          fill="transparent"
          opacity={0.4}
        />

        {/* Value circle (foreground) */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="url(#gaugeGradient)"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="transparent"
          // Rotate start to top (-90 degrees)
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>

      {/* Central texts */}
      <View style={styles.contentContainer}>
        <Text style={styles.scoreText}>{score}</Text>
        <Text style={styles.subtitleText}>{subtitle}</Text>
        <View style={[styles.badge, { backgroundColor: strokeColor + '20', borderColor: strokeColor }]}>
          <Text style={[styles.badgeText, { color: strokeColor }]}>{statusText}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  svg: {
    position: 'absolute',
  },
  contentContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  scoreText: {
    fontSize: 54,
    fontWeight: '900',
    color: theme.colors.textPrimary,
    fontFamily: theme.typography.fontFamily.sans,
    letterSpacing: -1,
  },
  subtitleText: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: 2,
    marginBottom: 6,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
});
