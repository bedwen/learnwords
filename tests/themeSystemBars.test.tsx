import { describe, it, expect, vi, afterEach } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

const { mockNativeThemeSetTheme } = vi.hoisted(() => ({
  mockNativeThemeSetTheme: vi.fn(() => Promise.resolve()),
}));

vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    Capacitor: {
      ...actual.Capacitor,
      isNativePlatform: vi.fn(() => false),
    },
    SystemBars: {
      setStyle: vi.fn(() => Promise.resolve()),
    },
    registerPlugin: vi.fn((pluginName: string) => {
      if (pluginName === 'NativeTheme') {
        return { setTheme: mockNativeThemeSetTheme };
      }
      return actual.registerPlugin(pluginName);
    }),
  };
});

import {
  ThemeProvider,
  THEME_COLORS,
  THEME_STORAGE_KEY,
  getInitialTheme,
  syncNativeSystemBars,
  syncThemeColorMeta,
} from '../src/context/ThemeContext';
import { useTheme } from '../src/hooks/useTheme';
import { ThemeToggle } from '../src/components/ui/ThemeToggle';
import capacitorConfig from '../capacitor.config';

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('ThemeProvider & useTheme', () => {
  it('shares the same theme state and toggleTheme callback across multiple ThemeToggle instances', () => {
    const snapshots: Array<ReturnType<typeof useTheme>> = [];
    function Probe() {
      snapshots.push(useTheme());
      return null;
    }

    const html = renderToStaticMarkup(
      <ThemeProvider>
        <Probe />
        <ThemeToggle />
        <Probe />
        <ThemeToggle />
      </ThemeProvider>
    );

    expect(snapshots).toHaveLength(2);
    expect(snapshots[0].theme).toBe(snapshots[1].theme);
    expect(snapshots[0].toggleTheme).toBe(snapshots[1].toggleTheme);
    expect(html.match(/aria-label="Switch to dark mode"/g)).toHaveLength(2);
  });

  it('throws a clear error when useTheme is called outside ThemeProvider', () => {
    function Probe() {
      useTheme();
      return null;
    }

    expect(() => renderToStaticMarkup(<Probe />)).toThrow(
      'useTheme must be used within a ThemeProvider'
    );
  });

  it('reads saved learnwords-theme from localStorage before falling back to prefers-color-scheme', () => {
    const storage = new Map<string, string>([[THEME_STORAGE_KEY, 'dark']]);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
      },
      matchMedia: () => ({ matches: false }),
    });
    expect(getInitialTheme()).toBe('dark');

    storage.set(THEME_STORAGE_KEY, 'light');
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
      },
      matchMedia: () => ({ matches: true }),
    });
    expect(getInitialTheme()).toBe('light');

    storage.clear();
    expect(getInitialTheme()).toBe('dark');
  });
});

describe('syncNativeSystemBars', () => {
  it('does not call SystemBars.setStyle on non-native web platforms', () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);

    syncNativeSystemBars('dark');
    syncNativeSystemBars('light');

    expect(SystemBars.setStyle).not.toHaveBeenCalled();
    expect(mockNativeThemeSetTheme).not.toHaveBeenCalled();
  });

  it('calls SystemBars.setStyle with Dark/Light without restricting bar on native platforms', () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const setStyleMock = vi.mocked(SystemBars.setStyle).mockResolvedValue();

    syncNativeSystemBars('dark');
    expect(setStyleMock).toHaveBeenCalledTimes(1);
    expect(setStyleMock).toHaveBeenLastCalledWith({ style: SystemBarsStyle.Dark });
    expect(setStyleMock.mock.calls[0][0]).not.toHaveProperty('bar');
    expect(mockNativeThemeSetTheme).toHaveBeenCalledTimes(1);
    expect(mockNativeThemeSetTheme).toHaveBeenLastCalledWith({ theme: 'dark' });

    syncNativeSystemBars('light');
    expect(setStyleMock).toHaveBeenCalledTimes(2);
    expect(setStyleMock).toHaveBeenLastCalledWith({ style: SystemBarsStyle.Light });
    expect(setStyleMock.mock.calls[1][0]).not.toHaveProperty('bar');
    expect(mockNativeThemeSetTheme).toHaveBeenCalledTimes(2);
    expect(mockNativeThemeSetTheme).toHaveBeenLastCalledWith({ theme: 'light' });
  });

  it('catches rejected promises and synchronous errors safely', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(SystemBars.setStyle).mockRejectedValueOnce(new Error('Unsupported'));
    mockNativeThemeSetTheme.mockRejectedValueOnce(new Error('Unimplemented'));

    expect(() => syncNativeSystemBars('dark')).not.toThrow();
    await Promise.resolve();

    vi.mocked(SystemBars.setStyle).mockImplementationOnce(() => {
      throw new Error('Sync failure');
    });
    mockNativeThemeSetTheme.mockImplementationOnce(() => {
      throw new Error('NativeTheme sync failure');
    });
    expect(() => syncNativeSystemBars('light')).not.toThrow();
    expect(mockNativeThemeSetTheme).toHaveBeenCalledTimes(2);
  });
});

describe('syncThemeColorMeta', () => {
  it('updates existing <meta name="theme-color"> content for light and dark themes', () => {
    const attrs = new Map<string, string>([['content', '#F9F7F2']]);
    const metaEl = {
      setAttribute: (name: string, value: string) => attrs.set(name, value),
    };
    vi.stubGlobal('document', {
      querySelector: (selector: string) =>
        selector === 'meta[name="theme-color"]' ? metaEl : null,
      head: null,
    });

    syncThemeColorMeta('dark');
    expect(attrs.get('content')).toBe(THEME_COLORS.dark);
    expect(attrs.get('content')).toBe('#141716');

    syncThemeColorMeta('light');
    expect(attrs.get('content')).toBe(THEME_COLORS.light);
    expect(attrs.get('content')).toBe('#F9F7F2');
  });
});

describe('Capacitor SystemBars, Android DayNight styles, and index.html configuration', () => {
  it('declares SystemBars plugin config in capacitor.config.ts', () => {
    expect(capacitorConfig.plugins?.SystemBars).toEqual({
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
    });
  });

  it('removes @capacitor/status-bar from package.json', () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'));
    expect(pkg.dependencies?.['@capacitor/status-bar']).toBeUndefined();
    expect(pkg.devDependencies?.['@capacitor/status-bar']).toBeUndefined();
  });

  it('sets Warm Vellum and Nocturnal Slate windowBackground in Android DayNight styles', () => {
    const lightStyles = readFileSync(
      resolve(process.cwd(), 'android/app/src/main/res/values/styles.xml'),
      'utf-8'
    );
    const nightStyles = readFileSync(
      resolve(process.cwd(), 'android/app/src/main/res/values-night/styles.xml'),
      'utf-8'
    );

    expect(lightStyles).toContain('<item name="android:windowBackground">#F9F7F2</item>');
    expect(nightStyles).toContain('name="AppTheme.NoActionBar"');
    expect(nightStyles).toContain('<item name="android:windowBackground">#141716</item>');
  });

  it('configures AndroidX Theme.SplashScreen in both light and night styles and removes legacy splash.png assets', () => {
    const resDir = resolve(process.cwd(), 'android/app/src/main/res');
    const lightStyles = readFileSync(resolve(resDir, 'values/styles.xml'), 'utf-8');
    const nightStyles = readFileSync(resolve(resDir, 'values-night/styles.xml'), 'utf-8');

    expect(lightStyles).toContain('name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen"');
    expect(lightStyles).toContain('<item name="windowSplashScreenBackground">#F9F7F2</item>');
    expect(lightStyles).toContain(
      '<item name="windowSplashScreenAnimatedIcon">@drawable/ic_splash_emblem</item>'
    );
    expect(lightStyles).toContain(
      '<item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>'
    );
    expect(lightStyles).not.toContain('@drawable/splash');

    expect(nightStyles).toContain('name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen"');
    expect(nightStyles).toContain('<item name="windowSplashScreenBackground">#141716</item>');
    expect(nightStyles).toContain(
      '<item name="windowSplashScreenAnimatedIcon">@drawable/ic_splash_emblem</item>'
    );
    expect(nightStyles).toContain(
      '<item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>'
    );

    expect(existsSync(resolve(resDir, 'drawable/ic_splash_emblem.xml'))).toBe(true);

    const drawableDirs = readdirSync(resDir).filter((name) => name.startsWith('drawable'));
    for (const dir of drawableDirs) {
      expect(existsSync(resolve(resDir, dir, 'splash.png'))).toBe(false);
    }
  });

  it('restores saved night mode and installs SplashScreen before super.onCreate while keeping uiMode in configChanges', () => {
    const mainActivity = readFileSync(
      resolve(process.cwd(), 'android/app/src/main/java/com/bedwen/learnwords/MainActivity.java'),
      'utf-8'
    );
    const manifest = readFileSync(
      resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
      'utf-8'
    );

    const applyNightIdx = mainActivity.indexOf('NativeThemePlugin.applySavedNightMode(this)');
    const installSplashIdx = mainActivity.indexOf('SplashScreen.installSplashScreen(this)');
    const registerNativeThemeIdx = mainActivity.indexOf('registerPlugin(NativeThemePlugin.class)');
    const superOnCreateIdx = mainActivity.indexOf('super.onCreate(savedInstanceState)');

    expect(applyNightIdx).toBeGreaterThan(-1);
    expect(installSplashIdx).toBeGreaterThan(applyNightIdx);
    expect(registerNativeThemeIdx).toBeGreaterThan(-1);
    expect(superOnCreateIdx).toBeGreaterThan(installSplashIdx);
    expect(superOnCreateIdx).toBeGreaterThan(registerNativeThemeIdx);

    expect(manifest).toMatch(/android:configChanges="[^"]*uiMode[^"]*"/);
  });

  it('uses a single dynamic theme-color meta tag updated by the inline startup script in index.html', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    const themeColorTags = html.match(/<meta\s+name="theme-color"[^>]*>/g) ?? [];
    expect(themeColorTags).toHaveLength(1);
    expect(themeColorTags[0]).not.toContain('media=');
    expect(html).toContain("document.querySelector('meta[name=\"theme-color\"]')");
    expect(html).toContain("'#141716'");
    expect(html).toContain("'#F9F7F2'");
  });
});
