import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPingUrl,
  buildProbeUrl,
  calculateGaugeProgress,
  calculatePacingDelayMs,
  computeMovingAverageSpeed,
  formatDataSize,
  formatSpeed,
  getDynamicGaugeCeiling,
  getProfileConfig,
  isCapacitorRuntime,
  MAX_CUSTOM_KBPS,
  MIN_CUSTOM_KBPS,
} from './networkMetrics';

test('getProfileConfig returns preset and clamped custom profiles', () => {
  const high = getProfileConfig('high', 500);
  assert.equal(high.targetKbps, 1024);
  assert.equal(high.concurrency, 3);

  const customTooLow = getProfileConfig('custom', 10);
  assert.equal(customTooLow.targetKbps, MIN_CUSTOM_KBPS);

  const customTooHigh = getProfileConfig('custom', 99999);
  assert.equal(customTooHigh.targetKbps, MAX_CUSTOM_KBPS);

  const customValid = getProfileConfig('custom', 1024);
  assert.equal(customValid.targetKbps, 1024);
  assert.equal(customValid.concurrency, 3);
});

test('formatSpeed converts bytes/sec to B/s, KB/s, and MB/s cleanly', () => {
  assert.deepEqual(formatSpeed(0), { value: '0', unit: 'B/s', raw: 0 });
  assert.deepEqual(formatSpeed(512), { value: '512', unit: 'B/s', raw: 512 });
  assert.deepEqual(formatSpeed(512 * 1024), { value: '512', unit: 'KB/s', raw: 512 * 1024 });
  assert.deepEqual(formatSpeed(1024 * 1024), { value: '1.00', unit: 'MB/s', raw: 1024 * 1024 });
  assert.deepEqual(formatSpeed(1.5 * 1024 * 1024), {
    value: '1.50',
    unit: 'MB/s',
    raw: 1.5 * 1024 * 1024,
  });
});

test('formatDataSize formats cumulative bytes accurately', () => {
  assert.equal(formatDataSize(0).value, '0');
  assert.equal(formatDataSize(0).unit, 'B');
  assert.equal(formatDataSize(2048).value, '2.0');
  assert.equal(formatDataSize(2048).unit, 'KB');
  assert.equal(formatDataSize(5 * 1024 * 1024).value, '5.00');
  assert.equal(formatDataSize(5 * 1024 * 1024).unit, 'MB');
  assert.equal(formatDataSize(2 * 1024 * 1024 * 1024).value, '2.00');
  assert.equal(formatDataSize(2 * 1024 * 1024 * 1024).unit, 'GB');
});

test('computeMovingAverageSpeed filters outside window and averages bytes/sec', () => {
  const now = 10_000;
  const samples = [
    { timestamp: 5_000, bytes: 999_999 }, // outside 2000ms window
    { timestamp: 8_500, bytes: 512 * 1024 },
    { timestamp: 9_500, bytes: 512 * 1024 },
  ];

  const speed = computeMovingAverageSpeed(samples, 2000, now);
  // 1 MB over (10000 - 8500 + 250) = 1750ms -> ~598 KB/s
  assert.ok(speed > 550 * 1024 && speed < 650 * 1024);
  assert.equal(computeMovingAverageSpeed([], 2000, now), 0);
});

test('gauge scaling and progress clamp properly', () => {
  const mb = 1024 * 1024;
  assert.equal(getDynamicGaugeCeiling(0.5 * mb, 1.0 * mb), 1.5 * mb);
  assert.equal(getDynamicGaugeCeiling(2.0 * mb, 2.0 * mb), 3 * mb);

  assert.equal(calculateGaugeProgress(0, 1.5 * mb), 0);
  assert.equal(calculateGaugeProgress(0.75 * mb, 1.5 * mb), 0.5);
  assert.equal(calculateGaugeProgress(5 * mb, 1.5 * mb), 1);
});

test('calculatePacingDelayMs honors targetKbps and unthrottled mode', () => {
  // Unthrottled max mode returns minPauseMs
  assert.equal(
    calculatePacingDelayMs({
      chunkBytes: 64 * 1024,
      durationMs: 20,
      targetKbps: 0,
      concurrency: 4,
      minPauseMs: 0,
    }),
    0
  );

  // Target 512 KB/s across 2 workers = 256 KB/s per worker.
  // 64 KB should take 250ms; if transfer took 50ms, delay should be 200ms.
  assert.equal(
    calculatePacingDelayMs({
      chunkBytes: 64 * 1024,
      durationMs: 50,
      targetKbps: 512,
      concurrency: 2,
      minPauseMs: 10,
    }),
    200
  );
});

test('isCapacitorRuntime and probe URL builders handle local and APK modes', () => {
  assert.equal(isCapacitorRuntime(undefined), false);
  assert.equal(isCapacitorRuntime({ location: { protocol: 'http:' } }), false);
  assert.equal(isCapacitorRuntime({ location: { protocol: 'capacitor:' } }), true);
  assert.equal(
    isCapacitorRuntime({ Capacitor: { isNativePlatform: () => true } }),
    true
  );

  assert.equal(buildPingUrl('local', 123), '/api/ping?t=123');
  assert.equal(
    buildPingUrl('external', 123),
    'https://speed.cloudflare.com/__down?bytes=0&t=123'
  );

  assert.equal(buildProbeUrl('local', 65536, 1, 999), '/api/probe?bytes=65536&w=1&t=999');
  assert.equal(
    buildProbeUrl('external', 65536, 1, 999),
    'https://speed.cloudflare.com/__down?bytes=65536&w=1&t=999'
  );
});
