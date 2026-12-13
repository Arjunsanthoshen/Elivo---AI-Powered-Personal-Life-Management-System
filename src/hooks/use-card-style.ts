import { StyleSheet } from 'react-native';

import { Controls } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function useCardStyle() {
  const theme = useTheme();
  return {
    backgroundColor: theme.card,
    borderColor: theme.divider,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Controls.radius,
    boxShadow: `0 3px 6px ${theme.shadow}`,
  };
}
