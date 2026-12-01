package com.territoryrunning.app;

import android.content.Context;
import android.content.Intent;
import android.health.connect.HealthConnectException;
import android.health.connect.HealthConnectManager;
import android.health.connect.InsertRecordsResponse;
import android.health.connect.datatypes.DistanceRecord;
import android.health.connect.datatypes.ExerciseSessionRecord;
import android.health.connect.datatypes.ExerciseSessionType;
import android.health.connect.datatypes.Metadata;
import android.health.connect.datatypes.Record;
import android.health.connect.datatypes.units.Length;
import android.os.Build;
import android.os.OutcomeReceiver;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executor;

/**
 * Writes finished runs to Google Health Connect using the API built into Android 14+ (android.health.connect),
 * so the app adds no library. Only two write permissions are declared: exercise sessions and distance. Nothing is
 * read. On Android 13 and older isAvailable() reports "android-version" and no Health Connect class is loaded.
 * Records carry clientRecordId "territory-run:<runId>", so writing the same run twice replaces instead of duplicating.
 */
@CapacitorPlugin(
    name = "HealthConnect",
    permissions = {
        @Permission(alias = "health", strings = { "android.permission.health.WRITE_EXERCISE", "android.permission.health.WRITE_DISTANCE" })
    }
)
public class HealthConnectPlugin extends Plugin {
    static final long MAX_DURATION_S = 24 * 3600;
    static final double MAX_DISTANCE_M = 300_000;

    static boolean supported() { return Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE; }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject result = new JSObject();
        if (!supported()) { result.put("available", false); result.put("reason", "android-version"); call.resolve(result); return; }
        boolean present = Api34.manager(getContext()) != null;
        result.put("available", present);
        if (!present) result.put("reason", "not-installed");
        call.resolve(result);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        if (!supported()) { call.reject("Health Connect needs Android 14 or newer.", "UNAVAILABLE"); return; }
        try { getActivity().startActivity(Api34.settingsIntent(getContext())); call.resolve(); }
        catch (Exception e) { call.reject("Could not open Health Connect settings.", "UNAVAILABLE"); }
    }

    @PluginMethod
    public void writeWorkout(PluginCall call) {
        if (!supported()) { call.reject("Health Connect needs Android 14 or newer.", "UNAVAILABLE"); return; }
        String id = call.getString("clientRecordId"), title = call.getString("title", "Territory run");
        Double distance = call.getDouble("distanceM");
        Instant start, end;
        try { start = Instant.parse(call.getString("startTime")); end = Instant.parse(call.getString("endTime")); }
        catch (Exception e) { call.reject("Start and end times are required.", "INVALID"); return; }
        if (id == null || !id.matches("territory-run:[0-9a-f-]{36}") || distance == null || !(distance > 0) || distance > MAX_DISTANCE_M
            || !end.isAfter(start) || Duration.between(start, end).getSeconds() > MAX_DURATION_S) {
            call.reject("The run cannot be written.", "INVALID"); return;
        }
        if (title.length() > 100) title = title.substring(0, 100);
        if (getPermissionState("health") != com.getcapacitor.PermissionState.GRANTED) { call.reject("Health Connect permission is not granted.", "DENIED"); return; }
        Api34.write(getContext(), id, start, end, distance, title, call);
    }

    @RequiresApi(api = Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    static final class Api34 {
        static HealthConnectManager manager(Context context) { return context.getSystemService(HealthConnectManager.class); }

        static Intent settingsIntent(Context context) {
            return new Intent(HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS)
                .putExtra(Intent.EXTRA_PACKAGE_NAME, context.getPackageName())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }

        static void write(Context context, String id, Instant start, Instant end, double distanceM, String title, PluginCall call) {
            HealthConnectManager manager = manager(context);
            if (manager == null) { call.reject("Health Connect is not available.", "UNAVAILABLE"); return; }
            List<Record> records = new ArrayList<>();
            records.add(new ExerciseSessionRecord.Builder(metadata(id), start, end, ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING).setTitle(title).build());
            records.add(new DistanceRecord.Builder(metadata(id + ":distance"), start, end, Length.fromMeters(distanceM)).build());
            Executor direct = Runnable::run;
            manager.insertRecords(records, direct, new OutcomeReceiver<InsertRecordsResponse, HealthConnectException>() {
                @Override public void onResult(InsertRecordsResponse response) { JSObject ok = new JSObject(); ok.put("written", response.getRecords().size()); call.resolve(ok); }
                @Override public void onError(@NonNull HealthConnectException error) {
                    call.reject("Health Connect did not accept the run.", error.getErrorCode() == HealthConnectException.ERROR_SECURITY ? "DENIED" : "FAILED");
                }
            });
        }

        static Metadata metadata(String clientRecordId) { return new Metadata.Builder().setClientRecordId(clientRecordId).setClientRecordVersion(1).build(); }
    }
}
