import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { theme } from '../styles/theme';
import { MaterialCommunityIcons } from '@expo/vector-icons';

export function MetricCard({ label, value, unit, icon, color = theme.colors.primary, size = 'medium' }) {
  const isLarge = size === 'large';
  
  return (
    <View style={[styles.card, isLarge && styles.cardLarge]}>
      <View style={[styles.iconContainer, { backgroundColor: color + '15' }]}>
        <MaterialCommunityIcons name={icon} size={isLarge ? 24 : 20} color={color} />
      </View>
      <View style={styles.content}>
        <Text style={styles.label}>{label}</Text>
        <Text style={[styles.value, isLarge && styles.valueLarge]}>
          {value}
          <Text style={styles.unit}> {unit}</Text>
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 130,
    margin: 4,
  },
  cardLarge: {
    padding: theme.spacing.lg,
  },
  iconContainer: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.md,
  },
  content: {
    flex: 1,
  },
  label: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  value: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  valueLarge: {
    fontSize: 22,
  },
  unit: {
    fontSize: 11,
    fontWeight: '400',
    color: theme.colors.textSecondary,
  },
});
