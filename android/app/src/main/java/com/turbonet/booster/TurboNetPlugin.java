package com.turbonet.booster;

import android.Manifest;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
        name = "TurboNet",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = { Manifest.permission.POST_NOTIFICATIONS }
                )
        }
)
public class TurboNetPlugin extends Plugin {

    @PluginMethod
    public void startBoost(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationsPermsCallback");
            return;
        }
        launchForegroundService(call);
    }

    @PermissionCallback
    private void notificationsPermsCallback(PluginCall call) {
        // Start foreground service even if user declines notification prompt
        launchForegroundService(call);
    }

    private void launchForegroundService(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, NetworkKeepAliveService.class);
        intent.setAction(NetworkKeepAliveService.ACTION_START);
        putConfigExtras(intent, call);
        ContextCompat.startForegroundService(context, intent);

        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopBoost(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, NetworkKeepAliveService.class);
        intent.setAction(NetworkKeepAliveService.ACTION_STOP);
        context.startService(intent);

        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateConfig(PluginCall call) {
        if (NetworkKeepAliveService.isServiceActive()) {
            Context context = getContext();
            Intent intent = new Intent(context, NetworkKeepAliveService.class);
            intent.setAction(NetworkKeepAliveService.ACTION_UPDATE_CONFIG);
            putConfigExtras(intent, call);
            context.startService(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void resetStats(PluginCall call) {
        NetworkKeepAliveService.resetCounters();
        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject status = new JSObject();
        status.put("isActive", NetworkKeepAliveService.isServiceActive());
        status.put("currentSpeedBps", NetworkKeepAliveService.getCurrentSpeedBps());
        status.put("peakSpeedBps", NetworkKeepAliveService.getPeakSpeedBps());
        status.put("totalDownloadedBytes", NetworkKeepAliveService.getTotalDownloadedBytes());
        status.put("sessionDownloadedBytes", NetworkKeepAliveService.getSessionDownloadedBytes());
        status.put("concurrency", NetworkKeepAliveService.getActiveConcurrency());
        status.put("targetKbps", NetworkKeepAliveService.getTargetKbps());

        int latency = NetworkKeepAliveService.getLatencyMs();
        if (latency >= 0) {
            status.put("latencyMs", latency);
        } else {
            status.put("latencyMs", JSObject.NULL);
        }

        fillNetworkInfo(status);
        call.resolve(status);
    }

    @PluginMethod
    public void openHotspotSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent tetherIntent = new Intent();
            tetherIntent.setComponent(new ComponentName("com.android.settings", "com.android.settings.TetherSettings"));
            tetherIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(tetherIntent);
            call.resolve();
            return;
        } catch (Exception ignored) {
        }

        try {
            Intent wirelessIntent = new Intent(Settings.ACTION_WIRELESS_SETTINGS);
            wirelessIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(wirelessIntent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Unable to open hotspot settings", e);
        }
    }

    private void putConfigExtras(Intent intent, PluginCall call) {
        Integer targetKbps = call.getInt("targetKbps", 0);
        Integer concurrency = call.getInt("concurrency", 3);
        Integer chunkBytes = call.getInt("chunkBytes", 64 * 1024);
        Integer minPauseMs = call.getInt("minPauseMs", 20);
        String labelAr = call.getString("labelAr", "أقصى سرعة");

        intent.putExtra(NetworkKeepAliveService.EXTRA_TARGET_KBPS, targetKbps != null ? targetKbps : 0);
        intent.putExtra(NetworkKeepAliveService.EXTRA_CONCURRENCY, concurrency != null ? concurrency : 3);
        intent.putExtra(NetworkKeepAliveService.EXTRA_CHUNK_BYTES, chunkBytes != null ? chunkBytes : 64 * 1024);
        intent.putExtra(NetworkKeepAliveService.EXTRA_MIN_PAUSE_MS, minPauseMs != null ? minPauseMs : 20);
        intent.putExtra(NetworkKeepAliveService.EXTRA_LABEL_AR, labelAr != null ? labelAr : "أقصى سرعة");
    }

    private void fillNetworkInfo(JSObject status) {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) {
                status.put("networkType", JSObject.NULL);
                status.put("downlinkMbps", JSObject.NULL);
                return;
            }
            Network active = cm.getActiveNetwork();
            if (active == null) {
                status.put("networkType", "offline");
                status.put("downlinkMbps", 0);
                return;
            }
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            if (caps == null) {
                status.put("networkType", JSObject.NULL);
                status.put("downlinkMbps", JSObject.NULL);
                return;
            }
            String type = "mobile";
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                type = "Wi-Fi";
            } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                type = "Cellular";
            } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                type = "Ethernet";
            }
            int downKbps = caps.getLinkDownstreamBandwidthKbps();
            status.put("networkType", type);
            status.put("downlinkMbps", Math.round((downKbps / 1000.0) * 10.0) / 10.0);
        } catch (Exception ignored) {
            status.put("networkType", JSObject.NULL);
            status.put("downlinkMbps", JSObject.NULL);
        }
    }
}
