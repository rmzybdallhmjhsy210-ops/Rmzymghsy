/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Info, Router, Wifi } from 'lucide-react';
import { DataCounterCard } from './components/DataCounterCard';
import { SpeedControlPanel } from './components/SpeedControlPanel';
import { SpeedometerGauge } from './components/SpeedometerGauge';
import { SpeedWaveform } from './components/SpeedWaveform';
import { useNetworkBooster } from './hooks/useNetworkBooster';

export default function App() {
  const {
    isNativeAndroid,
    isActive,
    isCheckingOnce,
    profileId,
    activeProfile,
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
  } = useNetworkBooster();

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#0B1016] text-slate-100 flex flex-col"
    >
      {/* Clean Single-Row Top Bar */}
      <header className="border-b border-slate-800/80 bg-[#0E141C]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <Wifi className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            <span className="font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
              مقوّي الشبكة
            </span>
          </div>

          <div className="hidden md:flex items-center gap-3 text-xs text-slate-400">
            <span>{isActive ? 'الاتصال نشط الآن' : 'في وضع الاستعداد'}</span>
            <span aria-hidden="true">·</span>
            <span>
              الاستجابة:{' '}
              <strong className="font-mono-num text-slate-200" dir="ltr">
                {latencyMs !== null ? `${latencyMs} ms` : '--'}
              </strong>
            </span>
            {connectionInfo.effectiveType && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  الشبكة:{' '}
                  <strong className="font-mono-num text-slate-200 uppercase" dir="ltr">
                    {connectionInfo.effectiveType}
                  </strong>
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={toggleBoost}
            data-testid="header-toggle-button"
            className={`min-h-[40px] rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              isActive
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/40 hover:bg-rose-500/25'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            }`}
          >
            {isActive ? 'إيقاف سريع' : 'تفعيل سريع'}
          </button>
        </div>
      </header>

      {/* Main Single-Screen Workspace */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-5 sm:px-6 sm:py-8">
        {errorMessage && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-medium text-amber-200"
          >
            {errorMessage}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
          {/* Primary Focal Anchor: Central Boost Button & Real-Time Speedometer */}
          <div className="lg:col-span-6 flex flex-col">
            <SpeedometerGauge
              currentSpeedBps={currentSpeedBps}
              peakSpeedBps={peakSpeedBps}
              isActive={isActive}
              isCheckingOnce={isCheckingOnce}
              profileLabelAr={activeProfile.labelAr}
              onToggleBoost={toggleBoost}
            />
          </div>

          {/* Controls & Live Data Telemetry */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-5">
            <SpeedControlPanel
              isActive={isActive}
              profileId={profileId}
              activeProfile={activeProfile}
              customKbps={customKbps}
              onToggleBoost={setBoostEnabled}
              onSelectProfile={selectProfile}
              onChangeCustomKbps={updateCustomKbps}
            />

            <DataCounterCard
              totalDownloadedBytes={totalDownloadedBytes}
              sessionDownloadedBytes={sessionDownloadedBytes}
              concurrency={activeProfile.concurrency}
              isActive={isActive}
              isCheckingOnce={isCheckingOnce}
              onResetCounter={resetDataCounter}
              onRunQuickCheck={runQuickSpeedCheck}
            />

            <SpeedWaveform
              history={history}
              latencyMs={latencyMs}
              effectiveType={connectionInfo.effectiveType}
              downlinkMbps={connectionInfo.downlinkMbps}
              isActive={isActive}
            />
          </div>
        </div>

        {/* Concise Operational Note & Native Hotspot Shortcut */}
        <footer className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-800/70 bg-[#0E141C] px-4 py-3 text-xs leading-relaxed text-slate-400">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
            <p>
              {isNativeAndroid
                ? 'يعمل التطبيق كخدمة نظام مستمرة في الخلفية مع إبقاء المعالج والشبكة في وضع النشاط الدائم وقياس حقيقي لحركة البيانات عبر النظام؛ ولن يتوقف عند خروجك من التطبيق حتى تضغط إيقاف التقوية.'
                : 'يعمل هذا التطبيق على إبقاء قناة البيانات نشطة عبر طلبات متوازية منخفضة التأخير مع قياس حقيقي لسرعة الشبكة وحجم البيانات المحملة. عند التثبيت كتطبيق أندرويد يستمر العمل في الخلفية كخدمة نظام حتى بعد الخروج.'}
            </p>
          </div>
          {isNativeAndroid && (
            <button
              type="button"
              onClick={openHotspotSettings}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Router className="h-3.5 w-3.5 text-emerald-400" />
              <span>إعدادات نقطة الاتصال</span>
            </button>
          )}
        </footer>
      </main>
    </div>
  );
}
