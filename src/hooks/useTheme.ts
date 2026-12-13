import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'learnwords-theme';

function syncNativeStatusBar(theme: Theme) {
  if (!Capacitor.isNativePlatform()) return;
  const isDark = theme === 'dark';
  Promise.all([
    StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }),
    StatusBar.setBackgroundColor({ color: isDark ? '#141716' : '#F9F7F2' }),
  ]).catch(() => {
    // Ignore on platforms where StatusBar APIs are unavailable
  });
}

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';

  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') return stored;

  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    syncNativeStatusBar(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, toggleTheme };
}
