export type SpeedProfileId = 'eco' | 'balanced' | 'high' | 'max' | 'custom';

export interface SpeedProfileConfig {
  id: SpeedProfileId;
  labelAr: string;
  shortDescAr: string;
  /** Target throughput in Kilobytes per second (0 means unthrottled max speed) */
  targetKbps: number;
  /** Number of concurrent active HTTP streams */
  concurrency: number;
  /** Payload size per probe request in bytes */
  chunkBytes: number;
  /** Minimum rest interval between bursts per worker (ms) */
  minPauseMs: number;
}

export interface TransferSample {
  timestamp: number;
  bytes: number;
}

export interface FormattedValue {
  value: string;
  unit: string;
  raw: number;
}

export const PRESET_PROFILES: Record<Exclude<SpeedProfileId, 'custom'>, SpeedProfileConfig> = {
  eco: {
    id: 'eco',
    labelAr: 'تنشيط خفيف',
    shortDescAr: 'إبقاء الاتصال نشطاً بأقل استهلاك بيانات',
    targetKbps: 128,
    concurrency: 1,
    chunkBytes: 16 * 1024,
    minPauseMs: 120,
  },
  balanced: {
    id: 'balanced',
    labelAr: 'متوازن',
    shortDescAr: 'استقرار مستمر وتوازن بين السرعة والبيانات',
    targetKbps: 512,
    concurrency: 2,
    chunkBytes: 48 * 1024,
    minPauseMs: 40,
  },
  high: {
    id: 'high',
    labelAr: 'سريع (1 MB/s)',
    shortDescAr: 'دفع القناة للوصول إلى 1 ميجابايت/ثانية',
    targetKbps: 1024,
    concurrency: 3,
    chunkBytes: 96 * 1024,
    minPauseMs: 10,
  },
  max: {
    id: 'max',
    labelAr: 'أقصى سرعة',
    shortDescAr: 'فتح كامل التدفق المتاح بدون تقييد',
    targetKbps: 0,
    concurrency: 3,
    chunkBytes: 64 * 1024,
    minPauseMs: 20,
  },
};

export const MIN_CUSTOM_KBPS = 64;
export const MAX_CUSTOM_KBPS = 2048;

export function getProfileConfig(profileId: SpeedProfileId, customKbps: number): SpeedProfileConfig {
  if (profileId !== 'custom') {
    return PRESET_PROFILES[profileId];
  }

  const clampedKbps = Math.min(MAX_CUSTOM_KBPS, Math.max(MIN_CUSTOM_KBPS, Math.round(customKbps)));
  const concurrency = clampedKbps >= 1024 ? 3 : clampedKbps >= 384 ? 2 : 1;
  const chunkBytes = clampedKbps >= 1024 ? 96 * 1024 : clampedKbps >= 256 ? 48 * 1024 : 16 * 1024;

  return {
    id: 'custom',
    labelAr: 'سرعة مخصصة',
    shortDescAr: `تحديد السرعة المستهدفة عند ${clampedKbps} KB/s`,
    targetKbps: clampedKbps,
    concurrency,
    chunkBytes,
    minPauseMs: clampedKbps >= 1536 ? 0 : 20,
  };
}

/**
 * Computes real-time speed in Bytes/sec over a sliding time window.
 */
export function computeMovingAverageSpeed(
  samples: TransferSample[],
  windowMs: number,
  now: number
): number {
  if (samples.length === 0 || windowMs <= 0) {
    return 0;
  }

  const cutoff = now - windowMs;
  let totalBytes = 0;
  let oldestIncluded = now;

  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    if (s.timestamp >= cutoff && s.timestamp <= now) {
      totalBytes += s.bytes;
      if (s.timestamp < oldestIncluded) {
        oldestIncluded = s.timestamp;
      }
    }
  }

  if (totalBytes <= 0) {
    return 0;
  }

  // Use at least 500ms denominator to avoid unrealistic spikes on the first sample
  const effectiveSpanMs = Math.max(500, Math.min(windowMs, now - oldestIncluded + 250));
  return (totalBytes * 1000) / effectiveSpanMs;
}

/**
 * Formats speed from Bytes/sec into human-readable KB/s or MB/s.
 */
export function formatSpeed(bytesPerSec: number): FormattedValue {
  const safe = Math.max(0, Number.isFinite(bytesPerSec) ? bytesPerSec : 0);
  const kbPerSec = safe / 1024;

  if (kbPerSec >= 1000) {
    const mbPerSec = safe / (1024 * 1024);
    return {
      value: mbPerSec.toFixed(2),
      unit: 'MB/s',
      raw: safe,
    };
  }

  if (kbPerSec >= 1) {
    return {
      value: kbPerSec.toFixed(kbPerSec >= 100 ? 0 : 1),
      unit: 'KB/s',
      raw: safe,
    };
  }

  return {
    value: Math.round(safe).toString(),
    unit: 'B/s',
    raw: safe,
  };
}

/**
 * Formats cumulative downloaded bytes into B, KB, MB, or GB.
 */
export function formatDataSize(bytes: number): FormattedValue {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  const kb = 1024;
  const mb = 1024 * 1024;
  const gb = 1024 * 1024 * 1024;

  if (safe >= gb) {
    return { value: (safe / gb).toFixed(2), unit: 'GB', raw: safe };
  }
  if (safe >= mb) {
    return { value: (safe / mb).toFixed(2), unit: 'MB', raw: safe };
  }
  if (safe >= kb) {
    return { value: (safe / kb).toFixed(1), unit: 'KB', raw: safe };
  }
  return { value: Math.round(safe).toString(), unit: 'B', raw: safe };
}

/**
 * Determines the gauge scale ceiling (in bytes/sec) dynamically so 1 MB/s
 * always occupies a prominent readable zone on the speedometer.
 */
export function getDynamicGaugeCeiling(currentBytesPerSec: number, peakBytesPerSec: number): number {
  const reference = Math.max(currentBytesPerSec, peakBytesPerSec);
  const mb = 1024 * 1024;

  if (reference <= 1.4 * mb) return 1.5 * mb;
  if (reference <= 2.8 * mb) return 3 * mb;
  if (reference <= 4.8 * mb) return 5 * mb;
  if (reference <= 9.5 * mb) return 10 * mb;
  return Math.ceil(reference / (5 * mb)) * 5 * mb;
}

/**
 * Maps current speed to [0, 1] progress for the radial speedometer arc.
 */
export function calculateGaugeProgress(bytesPerSec: number, maxScaleBytesPerSec: number): number {
  if (maxScaleBytesPerSec <= 0 || !Number.isFinite(bytesPerSec)) {
    return 0;
  }
  return Math.min(1, Math.max(0, bytesPerSec / maxScaleBytesPerSec));
}

/**
 * Calculates how long a worker should wait after fetching `chunkBytes` in `durationMs`
 * so the aggregate across `concurrency` workers respects `targetKbps`.
 */
export function calculatePacingDelayMs(params: {
  chunkBytes: number;
  durationMs: number;
  targetKbps: number;
  concurrency: number;
  minPauseMs: number;
}): number {
  const { chunkBytes, durationMs, targetKbps, concurrency, minPauseMs } = params;

  if (targetKbps <= 0) {
    return Math.max(0, minPauseMs);
  }

  const perWorkerBytesPerSec = (targetKbps * 1024) / Math.max(1, concurrency);
  const idealTotalMs = (chunkBytes / perWorkerBytesPerSec) * 1000;
  const remainingWait = idealTotalMs - Math.max(0, durationMs);

  return Math.max(minPauseMs, Math.min(2000, Math.round(remainingWait)));
}

export type ProbeBackendMode = 'local' | 'external';

export function isCapacitorRuntime(win?: {
  Capacitor?: { isNativePlatform?: () => boolean };
  location?: { protocol?: string };
}): boolean {
  if (!win) return false;
  if (typeof win.Capacitor?.isNativePlatform === 'function' && win.Capacitor.isNativePlatform()) {
    return true;
  }
  const proto = win.location?.protocol;
  return proto === 'capacitor:' || proto === 'file:';
}

export function buildPingUrl(mode: ProbeBackendMode, cacheBust: number): string {
  if (mode === 'external') {
    return `https://speed.cloudflare.com/__down?bytes=0&t=${cacheBust}`;
  }
  return `/api/ping?t=${cacheBust}`;
}

export function buildProbeUrl(
  mode: ProbeBackendMode,
  chunkBytes: number,
  workerIndex: number | string,
  cacheBust: number
): string {
  const safeBytes = Math.max(1024, Math.floor(chunkBytes));
  if (mode === 'external') {
    return `https://speed.cloudflare.com/__down?bytes=${safeBytes}&w=${workerIndex}&t=${cacheBust}`;
  }
  return `/api/probe?bytes=${safeBytes}&w=${workerIndex}&t=${cacheBust}`;
}

