import { useCallback, useEffect, useRef, useState } from 'react';
import { isNativeAndroidRuntime, TurboNet } from '../utils/nativeBooster';
import {
  buildPingUrl,
  buildProbeUrl,
  calculatePacingDelayMs,
  computeMovingAverageSpeed,
  getProfileConfig,
  isCapacitorRuntime,
  ProbeBackendMode,
  SpeedProfileId,
  TransferSample,
} from '../utils/networkMetrics';

const STORAGE_TOTAL_BYTES_KEY = 'turbonet_total_downloaded_bytes';
const SPEED_WINDOW_MS = 2200;
const HISTORY_LIMIT = 36;

export interface ConnectionInfo {
  effectiveType: string | null;
  downlinkMbps: number | null;
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function readNavigatorConnection(): ConnectionInfo {
  const nav = navigator as Navigator & { connection?: NetworkInformationLike };
  if (!nav.connection) {
    return { effectiveType: null, downlinkMbps: null };
  }
  return {
    effectiveType: nav.connection.effectiveType ?? null,
    downlinkMbps: typeof nav.connection.downlink === 'number' ? nav.connection.downlink : null,
  };
}

function loadSavedTotalBytes(): number {
  try {
    const raw = localStorage.getItem(STORAGE_TOTAL_BYTES_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function useNetworkBooster() {
  const isNativeAndroid = isNativeAndroidRuntime();

  const [isActive, setIsActive] = useState(false);
  const [isCheckingOnce, setIsCheckingOnce] = useState(false);
  const [profileId, setProfileId] = useState<SpeedProfileId>('max');
  const [customKbps, setCustomKbpsState] = useState<number>(1024);

  const [currentSpeedBps, setCurrentSpeedBps] = useState<number>(0);
  const [peakSpeedBps, setPeakSpeedBps] = useState<number>(0);
  const [totalDownloadedBytes, setTotalDownloadedBytes] = useState<number>(() =>
    loadSavedTotalBytes()
  );
  const [sessionDownloadedBytes, setSessionDownloadedBytes] = useState<number>(0);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [history, setHistory] = useState<number[]>(() => Array(HISTORY_LIMIT).fill(0));
  const [connectionInfo, setConnectionInfo] = useState<ConnectionInfo>(() =>
    readNavigatorConnection()
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const samplesRef = useRef<TransferSample[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const activeRunIdRef = useRef<number>(0);
  const profileRef = useRef(getProfileConfig(profileId, customKbps));
  const probeModeRef = useRef<ProbeBackendMode>(
    isCapacitorRuntime(
      typeof window !== 'undefined'
        ? (window as unknown as {
            Capacitor?: { isNativePlatform?: () => boolean };
            location?: { protocol?: string };
          })
        : undefined
    )
      ? 'external'
      : 'local'
  );

  useEffect(() => {
    profileRef.current = getProfileConfig(profileId, customKbps);
  }, [profileId, customKbps]);

  useEffect(() => {
    if (isNativeAndroid) return;
    try {
      localStorage.setItem(STORAGE_TOTAL_BYTES_KEY, String(totalDownloadedBytes));
    } catch {
      // Ignore storage quota restrictions
    }
  }, [isNativeAndroid, totalDownloadedBytes]);

  // Listen to browser Network Information API if supported
  useEffect(() => {
    const nav = navigator as Navigator & { connection?: NetworkInformationLike };
    const conn = nav.connection;
    if (!conn || !conn.addEventListener) return;

    const handleChange = () => setConnectionInfo(readNavigatorConnection());
    conn.addEventListener('change', handleChange);
    return () => {
      conn.removeEventListener?.('change', handleChange);
    };
  }, []);

  // Native Android Foreground Service polling (persists across app exits)
  useEffect(() => {
    if (!isNativeAndroid) return;

    let cancelled = false;
    const syncNativeStatus = async () => {
      try {
        const status = await TurboNet.getStatus();
        if (cancelled) return;

        setIsActive(status.isActive);
        setCurrentSpeedBps(status.currentSpeedBps);
        setPeakSpeedBps(status.peakSpeedBps);
        setTotalDownloadedBytes(status.totalDownloadedBytes);
        setSessionDownloadedBytes(status.sessionDownloadedBytes);
        if (typeof status.latencyMs === 'number') {
          setLatencyMs(status.latencyMs);
        }
        if (status.networkType !== null || status.downlinkMbps !== null) {
          setConnectionInfo({
            effectiveType: status.networkType,
            downlinkMbps: status.downlinkMbps,
          });
        }
        if (status.isActive) {
          setHistory((prev) => [...prev.slice(1), status.currentSpeedBps]);
        }
      } catch {
        // Ignore transient bridge errors
      }
    };

    void syncNativeStatus();
    const pollMs = isActive ? 400 : 1500;
    const timer = window.setInterval(() => {
      void syncNativeStatus();
    }, pollMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isNativeAndroid, isActive]);

  const measurePing = useCallback(async (signal?: AbortSignal): Promise<number | null> => {
    const started = performance.now();
    try {
      const mode = probeModeRef.current;
      const res = await fetch(buildPingUrl(mode, Date.now()), {
        cache: 'no-store',
        signal,
      });

      if (mode === 'local') {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          probeModeRef.current = 'external';
          const extStart = performance.now();
          const extRes = await fetch(buildPingUrl('external', Date.now()), {
            cache: 'no-store',
            signal,
          });
          if (!extRes.ok) return null;
          await extRes.arrayBuffer();
          const extElapsed = Math.round(performance.now() - extStart);
          setLatencyMs(extElapsed);
          return extElapsed;
        }
        await res.json();
      } else {
        if (!res.ok) return null;
        await res.arrayBuffer();
      }

      const elapsed = Math.round(performance.now() - started);
      setLatencyMs(elapsed);
      return elapsed;
    } catch {
      return null;
    }
  }, []);

  // Baseline ping on mount (web mode or initial check before starting native service)
  useEffect(() => {
    const ctrl = new AbortController();
    void measurePing(ctrl.signal);
    return () => ctrl.abort();
  }, [measurePing]);

  const recordTransferredBytes = useCallback((bytes: number) => {
    if (bytes <= 0) return;
    const now = Date.now();
    samplesRef.current.push({ timestamp: now, bytes });
    const trimBefore = now - 5000;
    while (samplesRef.current.length > 0 && samplesRef.current[0].timestamp < trimBefore) {
      samplesRef.current.shift();
    }
    setTotalDownloadedBytes((prev) => prev + bytes);
    setSessionDownloadedBytes((prev) => prev + bytes);
  }, []);

  // Web-mode speedometer ticker
  useEffect(() => {
    if (isNativeAndroid) return;

    const interval = window.setInterval(() => {
      const now = Date.now();
      const speed = computeMovingAverageSpeed(samplesRef.current, SPEED_WINDOW_MS, now);

      if (!isActive && !isCheckingOnce && speed < 10) {
        setCurrentSpeedBps(0);
        return;
      }

      setCurrentSpeedBps(speed);
      setPeakSpeedBps((prev) => (speed > prev ? speed : prev));
      setHistory((prev) => [...prev.slice(1), speed]);
    }, 250);

    return () => window.clearInterval(interval);
  }, [isNativeAndroid, isActive, isCheckingOnce]);

  // Web-mode active boost workers loop (on Native Android, NetworkKeepAliveService runs in background!)
  useEffect(() => {
    if (isNativeAndroid) return;

    if (!isActive) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }

    const runId = ++activeRunIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setErrorMessage(null);

    const runWorker = async (workerIndex: number) => {
      while (!controller.signal.aborted && activeRunIdRef.current === runId) {
        const cfg = profileRef.current;

        if (workerIndex >= cfg.concurrency) {
          await new Promise((r) => setTimeout(r, 200));
          continue;
        }

        const started = performance.now();
        try {
          const response = await fetch(
            buildProbeUrl(probeModeRef.current, cfg.chunkBytes, workerIndex, Date.now()),
            {
              cache: 'no-store',
              signal: controller.signal,
            }
          );

          if (!response.ok) {
            if (probeModeRef.current === 'local') {
              probeModeRef.current = 'external';
              continue;
            }
            throw new Error(`HTTP ${response.status}`);
          }

          const contentType = response.headers.get('content-type') || '';
          if (probeModeRef.current === 'local' && contentType.includes('text/html')) {
            probeModeRef.current = 'external';
            continue;
          }

          if (response.body) {
            const reader = response.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value && value.byteLength > 0) {
                recordTransferredBytes(value.byteLength);
              }
            }
          } else {
            const buf = await response.arrayBuffer();
            recordTransferredBytes(buf.byteLength);
          }

          const durationMs = performance.now() - started;
          const waitMs = calculatePacingDelayMs({
            chunkBytes: cfg.chunkBytes,
            durationMs,
            targetKbps: cfg.targetKbps,
            concurrency: cfg.concurrency,
            minPauseMs: cfg.minPauseMs,
          });

          if (waitMs > 0 && !controller.signal.aborted) {
            await new Promise((resolve) => setTimeout(resolve, waitMs));
          }
        } catch {
          if (controller.signal.aborted) break;
          setErrorMessage('تعذر الوصول إلى نقطة القياس. تأكد من اتصال الشبكة.');
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      }
    };

    const workers = [0, 1, 2, 3].map((idx) => runWorker(idx));

    const pingTimer = window.setInterval(() => {
      if (!controller.signal.aborted) {
        void measurePing(controller.signal);
      }
    }, 2000);

    void Promise.allSettled(workers);

    return () => {
      controller.abort();
      window.clearInterval(pingTimer);
    };
  }, [isNativeAndroid, isActive, measurePing, recordTransferredBytes]);

  const setBoostEnabled = useCallback(
    (enabled: boolean) => {
      setErrorMessage(null);
      if (isNativeAndroid) {
        const cfg = profileRef.current;
        if (enabled) {
          setIsActive(true);
          void TurboNet.startBoost({
            targetKbps: cfg.targetKbps,
            concurrency: cfg.concurrency,
            chunkBytes: cfg.chunkBytes,
            minPauseMs: cfg.minPauseMs,
            labelAr: cfg.labelAr,
          }).catch(() => {
            setIsActive(false);
            setErrorMessage('تعذر تشغيل خدمة تقوية الشبكة في الخلفية.');
          });
        } else {
          setIsActive(false);
          setCurrentSpeedBps(0);
          void TurboNet.stopBoost().catch(() => {});
        }
        return;
      }

      setIsActive(enabled);
      if (!enabled) {
        samplesRef.current = [];
        setCurrentSpeedBps(0);
      }
    },
    [isNativeAndroid]
  );

  const toggleBoost = useCallback(() => {
    setBoostEnabled(!isActive);
  }, [isActive, setBoostEnabled]);

  const selectProfile = useCallback(
    (nextId: SpeedProfileId) => {
      setProfileId(nextId);
      if (isNativeAndroid) {
        const cfg = getProfileConfig(nextId, customKbps);
        void TurboNet.updateConfig({
          targetKbps: cfg.targetKbps,
          concurrency: cfg.concurrency,
          chunkBytes: cfg.chunkBytes,
          minPauseMs: cfg.minPauseMs,
          labelAr: cfg.labelAr,
        }).catch(() => {});
      }
    },
    [customKbps, isNativeAndroid]
  );

  const updateCustomKbps = useCallback(
    (kbps: number) => {
      setCustomKbpsState(kbps);
      setProfileId('custom');
      if (isNativeAndroid) {
        const cfg = getProfileConfig('custom', kbps);
        void TurboNet.updateConfig({
          targetKbps: cfg.targetKbps,
          concurrency: cfg.concurrency,
          chunkBytes: cfg.chunkBytes,
          minPauseMs: cfg.minPauseMs,
          labelAr: cfg.labelAr,
        }).catch(() => {});
      }
    },
    [isNativeAndroid]
  );

  const resetDataCounter = useCallback(() => {
    setTotalDownloadedBytes(0);
    setSessionDownloadedBytes(0);
    setPeakSpeedBps(0);
    samplesRef.current = [];
    setHistory(Array(HISTORY_LIMIT).fill(0));
    if (isNativeAndroid) {
      void TurboNet.resetStats().catch(() => {});
    }
  }, [isNativeAndroid]);

  const runQuickSpeedCheck = useCallback(async () => {
    if (isActive || isCheckingOnce) return;
    setIsCheckingOnce(true);
    setErrorMessage(null);

    const ctrl = new AbortController();
    const timeout = window.setTimeout(() => ctrl.abort(), 1800);

    try {
      await measurePing(ctrl.signal);
      const workers = [0, 1, 2].map(async (idx) => {
        for (let i = 0; i < 3; i += 1) {
          if (ctrl.signal.aborted) break;
          const res = await fetch(
            buildProbeUrl(probeModeRef.current, 128 * 1024, `${idx}-${i}`, Date.now()),
            {
              cache: 'no-store',
              signal: ctrl.signal,
            }
          );
          if (!res.ok) break;
          const buf = await res.arrayBuffer();
          recordTransferredBytes(buf.byteLength);
        }
      });
      await Promise.allSettled(workers);
    } catch {
      if (!ctrl.signal.aborted) {
        setErrorMessage('تعذر إتمام قياس السرعة.');
      }
    } finally {
      window.clearTimeout(timeout);
      setIsCheckingOnce(false);
    }
  }, [isActive, isCheckingOnce, measurePing, recordTransferredBytes]);

  const openHotspotSettings = useCallback(() => {
    if (!isNativeAndroid) return;
    void TurboNet.openHotspotSettings().catch(() => {
      setErrorMessage('تعذر فتح إعدادات نقطة الاتصال مباشرة من هذا الجهاز.');
    });
  }, [isNativeAndroid]);

  return {
    isNativeAndroid,
    isActive,
    isCheckingOnce,
    profileId,
    activeProfile: getProfileConfig(profileId, customKbps),
    customKbps,
    currentSpeedBps,
    peakSpeedBps,
    totalDownloadedBytes,
    sessionDownloadedBytes,
    latencyMs,
    history,
    connectionInfo,
    errorMessage,
    toggleBoost,
    setBoostEnabled,
    selectProfile,
    updateCustomKbps,
    resetDataCounter,
    runQuickSpeedCheck,
    openHotspotSettings,
  };
}
