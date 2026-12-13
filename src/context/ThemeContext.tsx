import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  Capacitor,
  SystemBars,
  SystemBarsStyle,
  registerPlugin,
} from '@capacitor/core';

export type Theme = 'light' | 'dark';

export interface NativeThemePlugin {
  setTheme(options: { theme: Theme }): Promise<{ theme: Theme } | void>;
}

export const NativeTheme = registerPlugin<NativeThemePlugin>('NativeTheme');

export const THEME_STORAGE_KEY = 'learnwords-theme';

export const THEME_COLORS: Record<Theme, string> = {
  light: '#F9F7F2',
  dark: '#141716',
};

export interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';

  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Ignore storage access errors and fall back to system preference
  }

  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function syncThemeColorMeta(theme: Theme): void {
  if (typeof document === 'undefined') return;

  const color = THEME_COLORS[theme];
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta && document.head) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  meta?.setAttribute('content', color);
}

export function syncNativeSystemBars(theme: Theme): void {
  if (!Capacitor.isNativePlatform()) return;

  const style = theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
  try {
    Promise.resolve(SystemBars.setStyle({ style })).catch(() => {
      // Ignore on platforms where SystemBars APIs are unavailable
    });
  } catch {
    // Ignore synchronous errors on unsupported platforms
  }

  try {
    Promise.resolve(NativeTheme.setTheme({ theme })).catch(() => {
      // Ignore on platforms where NativeTheme plugin is unavailable
    });
  } catch {
    // Ignore synchronous errors on unsupported platforms
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
    syncThemeColorMeta(theme);
    syncNativeSystemBars(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'));
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, toggleTheme }),
    [theme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
