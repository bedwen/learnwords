package com.bedwen.learnwords;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.speech.tts.TextToSpeech;
import java.util.Locale;
import org.junit.Test;

public class NativeSpeechPluginTest {

    @Test
    public void resolvesBcp47AndUnderscoreLocaleTags() {
        Locale us = NativeSpeechPlugin.resolveLocale("en-US");
        assertEquals("en", us.getLanguage());
        assertEquals("US", us.getCountry());

        Locale gb = NativeSpeechPlugin.resolveLocale("en_GB");
        assertEquals("en", gb.getLanguage());
        assertEquals("GB", gb.getCountry());

        assertEquals(Locale.getDefault(), NativeSpeechPlugin.resolveLocale(null));
        assertEquals(Locale.getDefault(), NativeSpeechPlugin.resolveLocale("   "));
    }

    @Test
    public void clampsSpeechRateToSafeRange() {
        assertEquals(1.0f, NativeSpeechPlugin.clampSpeechRate(null), 0.0001f);
        assertEquals(1.0f, NativeSpeechPlugin.clampSpeechRate(Float.NaN), 0.0001f);
        assertEquals(1.0f, NativeSpeechPlugin.clampSpeechRate(Float.POSITIVE_INFINITY), 0.0001f);
        assertEquals(0.25f, NativeSpeechPlugin.clampSpeechRate(0.05f), 0.0001f);
        assertEquals(2.5f, NativeSpeechPlugin.clampSpeechRate(4.0f), 0.0001f);
        assertEquals(0.95f, NativeSpeechPlugin.clampSpeechRate(0.95f), 0.0001f);
    }

    @Test
    public void classifiesLanguageSupportResultsAccurately() {
        assertTrue(NativeSpeechPlugin.isLanguageSupportedResult(TextToSpeech.LANG_AVAILABLE));
        assertTrue(NativeSpeechPlugin.isLanguageSupportedResult(TextToSpeech.LANG_COUNTRY_AVAILABLE));
        assertTrue(NativeSpeechPlugin.isLanguageSupportedResult(TextToSpeech.LANG_COUNTRY_VAR_AVAILABLE));
        assertFalse(NativeSpeechPlugin.isLanguageSupportedResult(TextToSpeech.LANG_MISSING_DATA));
        assertFalse(NativeSpeechPlugin.isLanguageSupportedResult(TextToSpeech.LANG_NOT_SUPPORTED));
    }
}
