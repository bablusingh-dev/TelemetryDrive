export const theme = {
  colors: {
    // Brand & UI core
    background: '#0B0F19',       // Deep navy/slate black
    card: '#1E293B',             // Solid dark slate
    border: '#334155',           // Slate border
    primary: '#3B82F6',          // Electric cobalt blue
    primaryLight: 'rgba(59, 130, 246, 0.15)',
    textPrimary: '#F8FAFC',      // Clear off-white
    textSecondary: '#94A3B8',    // Muted slate gray
    
    // Status colors (Safety score semantic mapping)
    success: '#10B981',          // Emerald green (Safe / score >= 90)
    successLight: 'rgba(16, 185, 129, 0.15)',
    warning: '#F59E0B',          // Amber gold (Moderate / score 70-89)
    warningLight: 'rgba(245, 158, 11, 0.15)',
    danger: '#EF4444',           // Coral red (Critical / score < 70)
    dangerLight: 'rgba(239, 68, 68, 0.15)',
    
    // Accent categories
    accentBlue: '#0EA5E9',       // Cyan for duration / timing
    accentGreen: '#10B981',      // Emerald for distance
    accentYellow: '#EAB308',     // Yellow for turn events
    accentOrange: '#F97316',     // Orange for acceleration events
    accentRed: '#EF4444',        // Red for harsh braking events
    accentPurple: '#6366F1',     // NOT USED, using blue/cyan instead
  },
  typography: {
    fontFamily: {
      sans: 'System',
    },
    sizes: {
      xs: 12,
      sm: 14,
      md: 16,
      lg: 18,
      xl: 20,
      xxl: 24,
      title: 32,
      display: 48,
    },
    weights: {
      light: '300',
      regular: '400',
      medium: '500',
      semibold: '600',
      bold: '700',
      black: '900',
    }
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
  },
  borderRadius: {
    sm: 6,
    md: 12,
    lg: 18,
    xl: 24,
    full: 9999,
  },
  shadows: {
    sm: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.18,
      shadowRadius: 1.0,
      elevation: 1,
    },
    md: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.25,
      shadowRadius: 5.0,
      elevation: 4,
    },
    lg: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.35,
      shadowRadius: 10.0,
      elevation: 8,
    }
  }
};
