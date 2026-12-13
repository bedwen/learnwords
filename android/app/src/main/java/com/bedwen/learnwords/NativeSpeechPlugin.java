package com.bedwen.learnwords;

import android.content.Context;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicLong;

@CapacitorPlugin(name = "NativeSpeech")
public class NativeSpeechPlugin extends Plugin {

    private static final float DEFAULT_SPEECH_RATE = 1.0f;
    private static final float MIN_SPEECH_RATE = 0.25f;
    private static final float MAX_SPEECH_RATE = 2.5f;

    private enum EngineState {
        UNINITIALIZED,
        INITIALIZING,
        READY,
        FAILED,
        SHUTDOWN
    }

    private static final class PendingSpeakRequest {
        final PluginCall call;
        final String text;
        final String lang;
        final float rate;

        PendingSpeakRequest(PluginCall call, String text, String lang, float rate) {
            this.call = call;
            this.text = text;
            this.lang = lang;
            this.rate = rate;
        }
    }

    private final Object ttsLock = new Object();
    private final AtomicLong utteranceSequence = new AtomicLong(0);
    private final List<PluginCall> pendingAvailabilityCalls = new ArrayList<>();

    private TextToSpeech textToSpeech;
    private EngineState engineState = EngineState.UNINITIALIZED;
    private PendingSpeakRequest pendingSpeakRequest;
    private String activeUtteranceId;
    private PluginCall activeSpeakCall;

    static Locale resolveLocale(String langTag) {
        if (langTag == null) {
            return Locale.getDefault();
        }
        String normalized = langTag.trim().replace('_', '-');
        if (normalized.isEmpty()) {
            return Locale.getDefault();
        }
        Locale parsed = Locale.forLanguageTag(normalized);
        if (parsed == null || parsed.getLanguage() == null || parsed.getLanguage().isEmpty() || "und".equals(parsed.getLanguage())) {
            return Locale.getDefault();
        }
        return parsed;
    }

    static float clampSpeechRate(Float rate) {
        if (rate == null || Float.isNaN(rate) || Float.isInfinite(rate)) {
            return DEFAULT_SPEECH_RATE;
        }
        if (rate < MIN_SPEECH_RATE) {
            return MIN_SPEECH_RATE;
        }
        if (rate > MAX_SPEECH_RATE) {
            return MAX_SPEECH_RATE;
        }
        return rate;
    }

    static boolean isLanguageSupportedResult(int result) {
        return result != TextToSpeech.LANG_MISSING_DATA && result != TextToSpeech.LANG_NOT_SUPPORTED;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        if (call == null) {
            return;
        }

        boolean shouldInit = false;
        Boolean immediateResult = null;

        synchronized (ttsLock) {
            if (engineState == EngineState.READY && textToSpeech != null) {
                immediateResult = true;
            } else if (engineState == EngineState.FAILED || engineState == EngineState.SHUTDOWN) {
                immediateResult = false;
            } else {
                pendingAvailabilityCalls.add(call);
                if (engineState == EngineState.UNINITIALIZED) {
                    engineState = EngineState.INITIALIZING;
                    shouldInit = true;
                }
            }
        }

        if (immediateResult != null) {
            resolveAvailability(call, immediateResult);
            return;
        }

        if (shouldInit) {
            initializeEngine();
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        if (call == null) {
            return;
        }

        String rawText = call.getString("text");
        String text = rawText != null ? rawText.trim() : "";
        if (text.isEmpty()) {
            call.reject("Text to speak is required");
            return;
        }

        String lang = call.getString("lang");
        float rate = clampSpeechRate(call.getFloat("rate"));

        boolean shouldInit = false;
        boolean readyNow = false;
        boolean failedNow = false;
        PluginCall interruptedPendingCall = null;

        synchronized (ttsLock) {
            if (engineState == EngineState.READY && textToSpeech != null) {
                readyNow = true;
            } else if (engineState == EngineState.FAILED || engineState == EngineState.SHUTDOWN) {
                failedNow = true;
            } else {
                if (pendingSpeakRequest != null) {
                    interruptedPendingCall = pendingSpeakRequest.call;
                }
                pendingSpeakRequest = new PendingSpeakRequest(call, text, lang, rate);
                if (engineState == EngineState.UNINITIALIZED) {
                    engineState = EngineState.INITIALIZING;
                    shouldInit = true;
                }
            }
        }

        if (interruptedPendingCall != null) {
            resolveInterrupted(interruptedPendingCall);
        }

        if (failedNow) {
            call.reject("Text-to-speech engine is unavailable on this device");
            return;
        }

        if (readyNow) {
            performSpeak(new PendingSpeakRequest(call, text, lang, rate));
            return;
        }

        if (shouldInit) {
            initializeEngine();
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        PluginCall interruptedActive = null;
        PluginCall interruptedPending = null;
        TextToSpeech ttsToStop;

        synchronized (ttsLock) {
            interruptedActive = activeSpeakCall;
            activeSpeakCall = null;
            activeUtteranceId = null;

            if (pendingSpeakRequest != null) {
                interruptedPending = pendingSpeakRequest.call;
                pendingSpeakRequest = null;
            }
            ttsToStop = textToSpeech;
        }

        if (ttsToStop != null) {
            try {
                ttsToStop.stop();
            } catch (Throwable ignored) {
                // Best-effort stop on TTS engine
            }
        }

        if (interruptedActive != null) {
            resolveInterrupted(interruptedActive);
        }
        if (interruptedPending != null) {
            resolveInterrupted(interruptedPending);
        }

        if (call != null) {
            JSObject ret = new JSObject();
            ret.put("stopped", true);
            call.resolve(ret);
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        PluginCall interruptedActive;
        PluginCall interruptedPending = null;
        List<PluginCall> availabilityCalls;
        TextToSpeech ttsToShutdown;

        synchronized (ttsLock) {
            engineState = EngineState.SHUTDOWN;
            interruptedActive = activeSpeakCall;
            activeSpeakCall = null;
            activeUtteranceId = null;

            if (pendingSpeakRequest != null) {
                interruptedPending = pendingSpeakRequest.call;
                pendingSpeakRequest = null;
            }

            availabilityCalls = new ArrayList<>(pendingAvailabilityCalls);
            pendingAvailabilityCalls.clear();

            ttsToShutdown = textToSpeech;
            textToSpeech = null;
        }

        if (ttsToShutdown != null) {
            try {
                ttsToShutdown.stop();
            } catch (Throwable ignored) {
            }
            try {
                ttsToShutdown.shutdown();
            } catch (Throwable ignored) {
            }
        }

        if (interruptedActive != null) {
            resolveInterrupted(interruptedActive);
        }
        if (interruptedPending != null) {
            resolveInterrupted(interruptedPending);
        }
        for (PluginCall availabilityCall : availabilityCalls) {
            resolveAvailability(availabilityCall, false);
        }
    }

    private void initializeEngine() {
        Context context = getContext();
        if (context == null) {
            onEngineInitialized(null, TextToSpeech.ERROR);
            return;
        }

        final Context appContext = context.getApplicationContext();
        try {
            final TextToSpeech[] holder = new TextToSpeech[1];
            holder[0] = new TextToSpeech(appContext, status -> onEngineInitialized(holder[0], status));
        } catch (Throwable t) {
            onEngineInitialized(null, TextToSpeech.ERROR);
        }
    }

    private void onEngineInitialized(TextToSpeech initializedTts, int status) {
        List<PluginCall> availabilityCalls;
        PendingSpeakRequest speakToRun = null;
        boolean isReady = false;
        boolean shouldShutdownImmediately = false;

        synchronized (ttsLock) {
            if (engineState == EngineState.SHUTDOWN) {
                shouldShutdownImmediately = true;
                availabilityCalls = new ArrayList<>(pendingAvailabilityCalls);
                pendingAvailabilityCalls.clear();
                pendingSpeakRequest = null;
            } else if (status == TextToSpeech.SUCCESS && initializedTts != null) {
                textToSpeech = initializedTts;
                attachProgressListener(initializedTts);
                engineState = EngineState.READY;
                isReady = true;
                availabilityCalls = new ArrayList<>(pendingAvailabilityCalls);
                pendingAvailabilityCalls.clear();
                speakToRun = pendingSpeakRequest;
                pendingSpeakRequest = null;
            } else {
                engineState = EngineState.FAILED;
                shouldShutdownImmediately = initializedTts != null;
                availabilityCalls = new ArrayList<>(pendingAvailabilityCalls);
                pendingAvailabilityCalls.clear();
                speakToRun = pendingSpeakRequest;
                pendingSpeakRequest = null;
            }
        }

        if (shouldShutdownImmediately && initializedTts != null) {
            try {
                initializedTts.shutdown();
            } catch (Throwable ignored) {
            }
        }

        for (PluginCall availabilityCall : availabilityCalls) {
            resolveAvailability(availabilityCall, isReady);
        }

        if (speakToRun != null) {
            if (isReady) {
                performSpeak(speakToRun);
            } else {
                speakToRun.call.reject("Text-to-speech engine is unavailable on this device");
            }
        }
    }

    private void attachProgressListener(TextToSpeech tts) {
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                // Active state is managed immediately by the JS bridge upon starting playback.
            }

            @Override
            public void onDone(String utteranceId) {
                PluginCall completed = takeActiveCallIfMatches(utteranceId);
                if (completed != null) {
                    JSObject ret = new JSObject();
                    ret.put("spoken", true);
                    completed.resolve(ret);
                }
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onError(String utteranceId) {
                PluginCall failed = takeActiveCallIfMatches(utteranceId);
                if (failed != null) {
                    failed.reject("Text-to-speech playback failed");
                }
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                PluginCall failed = takeActiveCallIfMatches(utteranceId);
                if (failed != null) {
                    failed.reject("Text-to-speech playback failed (code " + errorCode + ")");
                }
            }

            @Override
            public void onStop(String utteranceId, boolean interrupted) {
                PluginCall stopped = takeActiveCallIfMatches(utteranceId);
                if (stopped != null) {
                    resolveInterrupted(stopped);
                }
            }
        });
    }

    private void performSpeak(PendingSpeakRequest request) {
        PluginCall interruptedPrevious;
        TextToSpeech tts;
        String utteranceId = "learnwords-tts-" + utteranceSequence.incrementAndGet();

        synchronized (ttsLock) {
            if (engineState != EngineState.READY || textToSpeech == null) {
                request.call.reject("Text-to-speech engine is unavailable on this device");
                return;
            }
            tts = textToSpeech;
            interruptedPrevious = activeSpeakCall;
            activeSpeakCall = request.call;
            activeUtteranceId = utteranceId;
        }

        if (interruptedPrevious != null) {
            resolveInterrupted(interruptedPrevious);
        }

        try {
            Locale targetLocale = resolveLocale(request.lang);
            int langStatus = tts.setLanguage(targetLocale);
            if (!isLanguageSupportedResult(langStatus) && targetLocale.getCountry() != null && !targetLocale.getCountry().isEmpty()) {
                Locale baseLocale = new Locale(targetLocale.getLanguage());
                langStatus = tts.setLanguage(baseLocale);
            }
            if (!isLanguageSupportedResult(langStatus)) {
                PluginCall failed = takeActiveCallIfMatches(utteranceId);
                if (failed != null) {
                    failed.reject("Speech voice data is not installed for this language");
                }
                return;
            }

            tts.setSpeechRate(request.rate);
            int speakStatus = tts.speak(request.text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
            if (speakStatus != TextToSpeech.SUCCESS) {
                PluginCall failed = takeActiveCallIfMatches(utteranceId);
                if (failed != null) {
                    failed.reject("Failed to start text-to-speech playback");
                }
            }
        } catch (Throwable t) {
            PluginCall failed = takeActiveCallIfMatches(utteranceId);
            if (failed != null) {
                failed.reject("Text-to-speech playback failed: " + t.getMessage());
            }
        }
    }

    private PluginCall takeActiveCallIfMatches(String utteranceId) {
        synchronized (ttsLock) {
            if (utteranceId != null && utteranceId.equals(activeUtteranceId)) {
                PluginCall call = activeSpeakCall;
                activeSpeakCall = null;
                activeUtteranceId = null;
                return call;
            }
            return null;
        }
    }

    private static void resolveAvailability(PluginCall call, boolean available) {
        JSObject ret = new JSObject();
        ret.put("available", available);
        call.resolve(ret);
    }

    private static void resolveInterrupted(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("spoken", false);
        ret.put("interrupted", true);
        call.resolve(ret);
    }
}
