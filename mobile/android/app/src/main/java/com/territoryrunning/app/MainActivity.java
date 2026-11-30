package com.territoryrunning.app;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.os.Build;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import android.graphics.Color;
import android.webkit.WebSettings;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        RecorderRegistration.register(this);
        // App-owned Health Connect writer (Android 14+ framework API, no library). Inactive until the runner opts in.
        registerPlugin(HealthConnectPlugin.class);
        super.onCreate(savedInstanceState);
        // Dynamic Type: hand the phone's font scale to CSS as the root font size (index.html reads it before first
        // paint) instead of WebView text zoom. Text zoom multiplies every final font size, which defeats the design
        // system's caps (titles stop near 130%, the hero figure is capped), so it is pinned to 100. A font-size change
        // in Android settings recreates this activity, so the value is always current. Framework API only.
        getBridge().getWebView().getSettings().setTextZoom(100);
        getBridge().getWebView().addJavascriptInterface(new DisplayScale(getResources().getConfiguration().fontScale), "TerritoryDisplay");
        // Without google-services.json Firebase is never initialised and the stock push plugin's register()
        // crashes the app. Replace it (same JS name) with a stub that resolves or rejects safely.
        if (!PushUnavailablePlugin.isConfigured(this)) {
            getBridge().registerPlugin(PushUnavailablePlugin.class);
        }
        // One inset owner: Capacitor SystemBars passes safe areas to CSS and
        // resizes for the IME. EdgeToEdge also opts older Android versions in.
        // AndroidX's automatic style adds a scrim on API 26-28. Request
        // transparent light bars explicitly. API 24-25 cannot render dark
        // navigation icons, so only those versions retain a deep-pine fallback.
        // auto() follows the phone's night mode; the web layer re-styles the bars
        // when the in-app Theme setting overrides it.
        EdgeToEdge.enable(this,
            SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            SystemBarStyle.auto(Color.TRANSPARENT, 0xFF14392C));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getBridge().getWebView().getSettings().setAlgorithmicDarkeningAllowed(false);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getBridge().getWebView().getSettings().setForceDark(WebSettings.FORCE_DARK_OFF);
        }
        // Opt out of Android's automatic inversion (our themes are hand-made) and
        // paint the WebView with the matching window colour until the page loads.
        boolean night = (getResources().getConfiguration().uiMode
            & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        getBridge().getWebView().setBackgroundColor(night ? 0xFF12110F : 0xFFF3EEE4);
        // The local Capacitor page uses HTTPS. Only debug builds may call an
        // HTTP development API on the Mac's LAN address.
        if (BuildConfig.DEBUG) {
            getBridge().getWebView().getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
    }

    /** Read-only: the system font scale, nothing else. */
    static final class DisplayScale {
        private final float scale;
        DisplayScale(float scale) { this.scale = scale; }
        @android.webkit.JavascriptInterface public float fontScale() { return scale; }
    }
}
