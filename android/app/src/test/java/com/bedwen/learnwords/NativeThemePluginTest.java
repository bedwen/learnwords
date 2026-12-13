package com.bedwen.learnwords;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import androidx.appcompat.app.AppCompatDelegate;
import org.junit.Test;

public class NativeThemePluginTest {

    @Test
    public void validatesLightAndDarkThemesOnly() {
        assertTrue(NativeThemePlugin.isValidTheme("light"));
        assertTrue(NativeThemePlugin.isValidTheme("dark"));
        assertFalse(NativeThemePlugin.isValidTheme(null));
        assertFalse(NativeThemePlugin.isValidTheme(""));
        assertFalse(NativeThemePlugin.isValidTheme("system"));
        assertFalse(NativeThemePlugin.isValidTheme("DARK"));
    }

    @Test
    public void mapsThemesToExpectedNightModes() {
        assertEquals(AppCompatDelegate.MODE_NIGHT_YES, NativeThemePlugin.resolveNightMode("dark"));
        assertEquals(AppCompatDelegate.MODE_NIGHT_NO, NativeThemePlugin.resolveNightMode("light"));
        assertEquals(AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM, NativeThemePlugin.resolveNightMode(null));
    }

    @Test
    public void resolvesExactWarmVellumAndNocturnalSlateColors() {
        assertEquals(0xFFF9F7F2, NativeThemePlugin.resolveBackgroundColor("light"));
        assertEquals(0xFF141716, NativeThemePlugin.resolveBackgroundColor("dark"));
    }
}
