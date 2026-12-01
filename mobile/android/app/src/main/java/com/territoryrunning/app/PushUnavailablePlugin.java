package com.territoryrunning.app;

import android.content.Context;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Native backstop for builds without google-services.json. The real PushNotifications plugin calls
 * FirebaseMessaging.getInstance() in register(); with no Firebase config that throws, and Capacitor rethrows
 * plugin exceptions on its handler thread, which kills the app. MainActivity registers this stub under the
 * same name after the bridge starts, so every JS call (including a stray register()) resolves or rejects
 * safely instead. It implements every method the real plugin exposes so no call is ever left hanging.
 */
@CapacitorPlugin(name = "PushNotifications")
public class PushUnavailablePlugin extends Plugin {

    static final String UNAVAILABLE = "Push notifications are not configured in this build.";

    /** True only when the build applied the Google services plugin and its generated app id is packaged. */
    public static boolean isConfigured(Context context) {
        if (!BuildConfig.PUSH_CONFIGURED) return false;
        return context.getResources().getIdentifier("google_app_id", "string", context.getPackageName()) != 0;
    }

    private void denied(PluginCall call) {
        JSObject result = new JSObject();
        result.put("receive", "denied");
        call.resolve(result);
    }

    @Override
    @PluginMethod
    public void checkPermissions(PluginCall call) { denied(call); }

    @Override
    @PluginMethod
    public void requestPermissions(PluginCall call) { denied(call); }

    @PluginMethod
    public void register(PluginCall call) { call.unavailable(UNAVAILABLE); }

    @PluginMethod
    public void unregister(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void getDeliveredNotifications(PluginCall call) {
        JSObject result = new JSObject();
        result.put("notifications", new JSArray());
        call.resolve(result);
    }

    @PluginMethod
    public void removeDeliveredNotifications(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void removeAllDeliveredNotifications(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void createChannel(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void deleteChannel(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void listChannels(PluginCall call) {
        JSObject result = new JSObject();
        result.put("channels", new JSArray());
        call.resolve(result);
    }
}
