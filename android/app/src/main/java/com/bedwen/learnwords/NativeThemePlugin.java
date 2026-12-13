package com.bedwen.learnwords;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.view.View;
import android.view.Window;
import androidx.appcompat.app.AppCompatDelegate;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeTheme")
public class NativeThemePlugin extends Plugin {

    public static final String PREFS_NAME = "learnwords_native_theme";
    public static final String KEY_THEME = "theme";
    public static final String THEME_LIGHT = "light";
    public static final String THEME_DARK = "dark";

    // Warm Vellum (#F9F7F2) and Nocturnal Slate (#141716)
    public static final int COLOR_LIGHT = 0xFFF9F7F2;
    public static final int COLOR_DARK = 0xFF141716;

    static boolean isValidTheme(String theme) {
        return THEME_LIGHT.equals(theme) || THEME_DARK.equals(theme);
    }

    static int resolveNightMode(String theme) {
        if (THEME_DARK.equals(theme)) {
            return AppCompatDelegate.MODE_NIGHT_YES;
        }
        if (THEME_LIGHT.equals(theme)) {
            return AppCompatDelegate.MODE_NIGHT_NO;
        }
        return AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM;
    }

    static int resolveBackgroundColor(String theme) {
        return THEME_DARK.equals(theme) ? COLOR_DARK : COLOR_LIGHT;
    }

    public static String getSavedTheme(Context context) {
        if (context == null) {
            return null;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String savedTheme = prefs.getString(KEY_THEME, null);
        return isValidTheme(savedTheme) ? savedTheme : null;
    }

    public static void applySavedNightMode(Context context) {
        String savedTheme = getSavedTheme(context);
        if (savedTheme != null) {
            AppCompatDelegate.setDefaultNightMode(resolveNightMode(savedTheme));
        }
    }

    public static void applyWindowBackground(Activity activity, String theme) {
        if (activity == null || !isValidTheme(theme)) {
            return;
        }
        Window window = activity.getWindow();
        if (window == null) {
            return;
        }
        View decorView = window.getDecorView();
        if (decorView != null) {
            decorView.setBackgroundColor(resolveBackgroundColor(theme));
        }
    }

    public static void applySavedWindowBackground(Activity activity) {
        if (activity == null) {
            return;
        }
        String savedTheme = getSavedTheme(activity);
        if (savedTheme != null) {
            applyWindowBackground(activity, savedTheme);
        }
    }

    @PluginMethod
    public void setTheme(PluginCall call) {
        if (call == null) {
            return;
        }

        String theme = call.getString("theme");
        if (!isValidTheme(theme)) {
            call.reject("Invalid theme: expected 'light' or 'dark'");
            return;
        }

        Context context = getContext();
        if (context != null) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_THEME, theme)
                .apply();
        }

        final int nightMode = resolveNightMode(theme);
        Runnable applyTask = () -> {
            AppCompatDelegate.setDefaultNightMode(nightMode);
            applyWindowBackground(getActivity(), theme);
            JSObject ret = new JSObject();
            ret.put("theme", theme);
            call.resolve(ret);
        };

        if (getBridge() != null) {
            getBridge().executeOnMainThread(applyTask);
        } else if (getActivity() != null) {
            getActivity().runOnUiThread(applyTask);
        } else {
            applyTask.run();
        }
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        applySavedWindowBackground(getActivity());
    }
}
