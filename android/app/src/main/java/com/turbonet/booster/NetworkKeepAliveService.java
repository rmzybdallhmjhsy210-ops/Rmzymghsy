package com.turbonet.booster;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.TrafficStats;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

public class NetworkKeepAliveService extends Service {

    public static final String ACTION_START = "com.turbonet.booster.ACTION_START";
    public static final String ACTION_STOP = "com.turbonet.booster.ACTION_STOP";
    public static final String ACTION_UPDATE_CONFIG = "com.turbonet.booster.ACTION_UPDATE_CONFIG";

    public static final String EXTRA_TARGET_KBPS = "targetKbps";
    public static final String EXTRA_CONCURRENCY = "concurrency";
    public static final String EXTRA_CHUNK_BYTES = "chunkBytes";
    public static final String EXTRA_MIN_PAUSE_MS = "minPauseMs";
    public static final String EXTRA_LABEL_AR = "labelAr";

    private static final String CHANNEL_ID = "turbonet_keepalive_channel";
    private static final int NOTIFICATION_ID = 7001;

    // Shared atomic state readable synchronously by TurboNetPlugin
    private static final AtomicBoolean sIsActive = new AtomicBoolean(false);
    private static final AtomicInteger sTargetKbps = new AtomicInteger(0);
    private static final AtomicInteger sConcurrency = new AtomicInteger(3);
    private static final AtomicInteger sChunkBytes = new AtomicInteger(64 * 1024);
    private static final AtomicInteger sMinPauseMs = new AtomicInteger(20);
    private static final AtomicReference<String> sLabelAr = new AtomicReference<>("أقصى سرعة");

    private static final AtomicLong sCurrentSpeedBps = new AtomicLong(0);
    private static final AtomicLong sPeakSpeedBps = new AtomicLong(0);
    private static final AtomicLong sTotalDownloadedBytes = new AtomicLong(0);
    private static final AtomicLong sSessionDownloadedBytes = new AtomicLong(0);
    private static final AtomicInteger sLatencyMs = new AtomicInteger(-1);

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    private ExecutorService workerPool;
    private ScheduledExecutorService monitorScheduler;
    private final AtomicBoolean loopRunning = new AtomicBoolean(false);

    private long lastTrafficRxBytes = -1L;
    private long lastTrafficTimestampMs = 0L;
    private final AtomicLong fallbackProbeBytesWindow = new AtomicLong(0);

    public static boolean isServiceActive() {
        return sIsActive.get();
    }

    public static long getCurrentSpeedBps() {
        return sIsActive.get() ? sCurrentSpeedBps.get() : 0L;
    }

    public static long getPeakSpeedBps() {
        return sPeakSpeedBps.get();
    }

    public static long getTotalDownloadedBytes() {
        return sTotalDownloadedBytes.get();
    }

    public static long getSessionDownloadedBytes() {
        return sSessionDownloadedBytes.get();
    }

    public static int getLatencyMs() {
        return sLatencyMs.get();
    }

    public static int getActiveConcurrency() {
        return sIsActive.get() ? sConcurrency.get() : 0;
    }

    public static int getTargetKbps() {
        return sTargetKbps.get();
    }

    public static void resetCounters() {
        sTotalDownloadedBytes.set(0L);
        sSessionDownloadedBytes.set(0L);
        sPeakSpeedBps.set(0L);
        if (!sIsActive.get()) {
            sCurrentSpeedBps.set(0L);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            if (sIsActive.get()) {
                promoteToForeground();
                startWorkersIfNeeded();
            }
            return START_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopBoosting();
            return START_NOT_STICKY;
        }

        if (intent.hasExtra(EXTRA_TARGET_KBPS)) {
            sTargetKbps.set(intent.getIntExtra(EXTRA_TARGET_KBPS, 0));
        }
        if (intent.hasExtra(EXTRA_CONCURRENCY)) {
            sConcurrency.set(Math.max(1, Math.min(4, intent.getIntExtra(EXTRA_CONCURRENCY, 3))));
        }
        if (intent.hasExtra(EXTRA_CHUNK_BYTES)) {
            sChunkBytes.set(Math.max(4096, intent.getIntExtra(EXTRA_CHUNK_BYTES, 64 * 1024)));
        }
        if (intent.hasExtra(EXTRA_MIN_PAUSE_MS)) {
            sMinPauseMs.set(Math.max(0, intent.getIntExtra(EXTRA_MIN_PAUSE_MS, 20)));
        }
        if (intent.hasExtra(EXTRA_LABEL_AR)) {
            String lbl = intent.getStringExtra(EXTRA_LABEL_AR);
            if (lbl != null && !lbl.isEmpty()) {
                sLabelAr.set(lbl);
            }
        }

        if (ACTION_UPDATE_CONFIG.equals(action)) {
            if (sIsActive.get()) {
                updateNotification();
            }
            return START_STICKY;
        }

        // ACTION_START
        if (!sIsActive.getAndSet(true)) {
            sSessionDownloadedBytes.set(0L);
            sCurrentSpeedBps.set(0L);
            long initialRx = TrafficStats.getTotalRxBytes();
            lastTrafficRxBytes = (initialRx != TrafficStats.UNSUPPORTED) ? initialRx : -1L;
            lastTrafficTimestampMs = System.currentTimeMillis();
        }

        promoteToForeground();
        acquireLocks();
        registerActiveNetworkRequest();
        startWorkersIfNeeded();

        return START_STICKY;
    }

    private void promoteToForeground() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void acquireLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TurboNet::KeepAliveLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire();
            }
        } catch (Exception ignored) {
        }

        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int mode = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                            ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                            : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "TurboNet::WifiLowLatencyLock");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    private void registerActiveNetworkRequest() {
        if (connectivityManager == null || networkCallback != null) {
            return;
        }
        try {
            NetworkRequest request = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_RESTRICTED)
                    .build();
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    // Keeps network binding active while foreground service runs
                }
            };
            connectivityManager.requestNetwork(request, networkCallback);
        } catch (Exception ignored) {
            networkCallback = null;
        }
    }

    private void unregisterActiveNetworkRequest() {
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {
            }
            networkCallback = null;
        }
    }

    private void startWorkersIfNeeded() {
        if (loopRunning.getAndSet(true)) {
            return;
        }

        workerPool = Executors.newFixedThreadPool(4);
        for (int i = 0; i < 4; i++) {
            final int workerIndex = i;
            workerPool.submit(() -> runWorkerLoop(workerIndex));
        }

        monitorScheduler = Executors.newSingleThreadScheduledExecutor();
        monitorScheduler.scheduleAtFixedRate(this::sampleTrafficAndRefreshNotification, 500, 500, TimeUnit.MILLISECONDS);
        monitorScheduler.scheduleAtFixedRate(this::measureLatencyOnce, 0, 2500, TimeUnit.MILLISECONDS);
    }

    private void runWorkerLoop(int workerIndex) {
        byte[] buffer = new byte[16 * 1024];
        while (loopRunning.get() && sIsActive.get()) {
            int activeConc = sConcurrency.get();
            if (workerIndex >= activeConc) {
                sleepQuietly(250);
                continue;
            }

            int chunkBytes = sChunkBytes.get();
            int targetKbps = sTargetKbps.get();
            int minPauseMs = sMinPauseMs.get();

            long startedMs = System.currentTimeMillis();
            long bytesReadThisCycle = downloadProbeChunk(chunkBytes, workerIndex, buffer);

            if (bytesReadThisCycle <= 0) {
                // Network hiccup or unreachable CDN; wait briefly before retry
                sleepQuietly(800);
                continue;
            }

            fallbackProbeBytesWindow.addAndGet(bytesReadThisCycle);
            long elapsedMs = Math.max(1L, System.currentTimeMillis() - startedMs);

            long delayMs = calculatePacingDelayMs(bytesReadThisCycle, elapsedMs, targetKbps, activeConc, minPauseMs);
            if (delayMs > 0 && loopRunning.get() && sIsActive.get()) {
                sleepQuietly(delayMs);
            }
        }
    }

    private long downloadProbeChunk(int chunkBytes, int workerIndex, byte[] buffer) {
        String primaryUrl = "https://speed.cloudflare.com/__down?bytes=" + chunkBytes
                + "&w=" + workerIndex + "&t=" + System.currentTimeMillis();
        long read = performHttpRead(primaryUrl, buffer);
        if (read > 0) {
            return read;
        }

        // Fallback probe if carrier/DNS blocks Cloudflare speed endpoint
        String fallbackUrl = "https://connectivitycheck.gstatic.com/generate_204?t=" + System.currentTimeMillis();
        return performHttpRead(fallbackUrl, buffer) > 0 ? 1024L : 0L;
    }

    private long performHttpRead(String urlString, byte[] buffer) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(4500);
            conn.setReadTimeout(6500);
            conn.setUseCaches(false);
            conn.setRequestProperty("Cache-Control", "no-store");
            conn.setRequestProperty("Connection", "keep-alive");

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                return (code == 204) ? 512L : 0L;
            }

            long total = 0L;
            try (InputStream is = conn.getInputStream()) {
                int n;
                while (loopRunning.get() && sIsActive.get() && (n = is.read(buffer)) != -1) {
                    total += n;
                }
            }
            return total > 0 ? total : 512L;
        } catch (Exception ignored) {
            return 0L;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void measureLatencyOnce() {
        if (!loopRunning.get() || !sIsActive.get()) {
            return;
        }
        HttpURLConnection conn = null;
        long started = System.nanoTime();
        try {
            URL url = new URL("https://connectivitycheck.gstatic.com/generate_204?t=" + System.currentTimeMillis());
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(3000);
            conn.setUseCaches(false);
            int code = conn.getResponseCode();
            if (code >= 200 && code < 400) {
                int ms = (int) ((System.nanoTime() - started) / 1_000_000L);
                sLatencyMs.set(Math.max(1, ms));
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private int tickCounter = 0;

    private void sampleTrafficAndRefreshNotification() {
        if (!sIsActive.get()) {
            return;
        }
        long nowMs = System.currentTimeMillis();
        long elapsedMs = Math.max(100L, nowMs - lastTrafficTimestampMs);
        lastTrafficTimestampMs = nowMs;

        long deltaBytes = 0L;
        long currentTotalRx = TrafficStats.getTotalRxBytes();
        long fallbackDelta = fallbackProbeBytesWindow.getAndSet(0L);

        if (currentTotalRx != TrafficStats.UNSUPPORTED && lastTrafficRxBytes >= 0L) {
            long rawDiff = currentTotalRx - lastTrafficRxBytes;
            lastTrafficRxBytes = currentTotalRx;
            deltaBytes = Math.max(0L, rawDiff);
        } else {
            lastTrafficRxBytes = currentTotalRx;
            deltaBytes = fallbackDelta;
        }

        // Smooth speed with exponential blend to keep gauge responsive without wild jitter
        long instantBps = (deltaBytes * 1000L) / elapsedMs;
        long prevBps = sCurrentSpeedBps.get();
        long smoothedBps = (prevBps == 0L) ? instantBps : ((prevBps * 3L) + (instantBps * 7L)) / 10L;

        sCurrentSpeedBps.set(smoothedBps);
        if (smoothedBps > sPeakSpeedBps.get()) {
            sPeakSpeedBps.set(smoothedBps);
        }
        if (deltaBytes > 0L) {
            sTotalDownloadedBytes.addAndGet(deltaBytes);
            sSessionDownloadedBytes.addAndGet(deltaBytes);
        }

        tickCounter++;
        if (tickCounter % 2 == 0) {
            updateNotification();
        }
    }

    private static long calculatePacingDelayMs(
            long chunkBytes,
            long durationMs,
            int targetKbps,
            int concurrency,
            int minPauseMs
    ) {
        if (targetKbps <= 0) {
            return Math.max(0L, minPauseMs);
        }
        double perWorkerBytesPerSec = (targetKbps * 1024.0) / Math.max(1, concurrency);
        double idealTotalMs = (chunkBytes / perWorkerBytesPerSec) * 1000.0;
        long remainingWait = Math.round(idealTotalMs - Math.max(0L, durationMs));
        return Math.max(minPauseMs, Math.min(2000L, remainingWait));
    }

    private void stopBoosting() {
        sIsActive.set(false);
        loopRunning.set(false);
        sCurrentSpeedBps.set(0L);

        if (monitorScheduler != null) {
            monitorScheduler.shutdownNow();
            monitorScheduler = null;
        }
        if (workerPool != null) {
            workerPool.shutdownNow();
            workerPool = null;
        }

        unregisterActiveNetworkRequest();
        releaseLocks();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        sIsActive.set(false);
        loopRunning.set(false);
        if (monitorScheduler != null) {
            monitorScheduler.shutdownNow();
            monitorScheduler = null;
        }
        if (workerPool != null) {
            workerPool.shutdownNow();
            workerPool = null;
        }
        unregisterActiveNetworkRequest();
        releaseLocks();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "تنشيط وتقوية الشبكة",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("يحافظ على عمل تقوية الشبكة في الخلفية حتى بعد الخروج من التطبيق");
            channel.setShowBadge(false);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void updateNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null && sIsActive.get()) {
            manager.notify(NOTIFICATION_ID, buildNotification());
        }
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPendingIntent = PendingIntent.getActivity(
                this,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, NetworkKeepAliveService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPendingIntent = PendingIntent.getService(
                this,
                1,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String speedText = formatSpeed(sCurrentSpeedBps.get());
        String dataText = formatData(sSessionDownloadedBytes.get());
        String contentText = String.format(
                Locale.US,
                "%s · السرعة: %s · المحمّل: %s",
                sLabelAr.get(),
                speedText,
                dataText
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("مقوّي الشبكة يعمل في الخلفية")
                .setContentText(contentText)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(contentPendingIntent)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "إيقاف التقوية", stopPendingIntent)
                .build();
    }

    private static String formatSpeed(long bps) {
        if (bps >= 1000L * 1024L) {
            return String.format(Locale.US, "%.2f MB/s", bps / (1024.0 * 1024.0));
        }
        if (bps >= 1024L) {
            return String.format(Locale.US, "%.0f KB/s", bps / 1024.0);
        }
        return bps + " B/s";
    }

    private static String formatData(long bytes) {
        if (bytes >= 1024L * 1024L * 1024L) {
            return String.format(Locale.US, "%.2f GB", bytes / (1024.0 * 1024.0 * 1024.0));
        }
        if (bytes >= 1024L * 1024L) {
            return String.format(Locale.US, "%.2f MB", bytes / (1024.0 * 1024.0));
        }
        if (bytes >= 1024L) {
            return String.format(Locale.US, "%.1f KB", bytes / 1024.0);
        }
        return bytes + " B";
    }

    private static void sleepQuietly(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }
}
