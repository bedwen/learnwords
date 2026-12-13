import { useContext } from 'react';
import {
  ThemeContext,
  THEME_COLORS,
  THEME_STORAGE_KEY,
  type Theme,
  type ThemeContextValue,
} from '../context/ThemeContext';

export { THEME_COLORS, THEME_STORAGE_KEY, type Theme, type ThemeContextValue };

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
