package com.bedwen.learnwords;

import android.os.Bundle;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        NativeThemePlugin.applySavedNightMode(this);
        SplashScreen.installSplashScreen(this);
        registerPlugin(LocalFileExportPlugin.class);
        registerPlugin(NativeThemePlugin.class);
        registerPlugin(NativeSpeechPlugin.class);
        super.onCreate(savedInstanceState);
        NativeThemePlugin.applySavedWindowBackground(this);
    }
}
