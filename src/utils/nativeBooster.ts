import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeBoostConfig {
  targetKbps: number;
  concurrency: number;
  chunkBytes: number;
  minPauseMs: number;
  labelAr: string;
}

export interface NativeBoostStatus {
  isActive: boolean;
  currentSpeedBps: number;
  peakSpeedBps: number;
  totalDownloadedBytes: number;
  sessionDownloadedBytes: number;
  concurrency: number;
  targetKbps: number;
  latencyMs: number | null;
  networkType: string | null;
  downlinkMbps: number | null;
}

export interface TurboNetNativePlugin {
  startBoost(config: NativeBoostConfig): Promise<{ started: boolean }>;
  stopBoost(): Promise<{ stopped: boolean }>;
  updateConfig(config: NativeBoostConfig): Promise<void>;
  resetStats(): Promise<void>;
  getStatus(): Promise<NativeBoostStatus>;
  openHotspotSettings(): Promise<void>;
}

export const TurboNet = registerPlugin<TurboNetNativePlugin>('TurboNet');

export function isNativeAndroidRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}
