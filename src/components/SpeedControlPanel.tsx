import { Gauge, SlidersHorizontal } from 'lucide-react';
import {
  MAX_CUSTOM_KBPS,
  MIN_CUSTOM_KBPS,
  PRESET_PROFILES,
  SpeedProfileConfig,
  SpeedProfileId,
} from '../utils/networkMetrics';

interface SpeedControlPanelProps {
  isActive: boolean;
  profileId: SpeedProfileId;
  activeProfile: SpeedProfileConfig;
  customKbps: number;
  onToggleBoost: (enabled: boolean) => void;
  onSelectProfile: (id: SpeedProfileId) => void;
  onChangeCustomKbps: (kbps: number) => void;
}

const PRESET_ORDER: Array<Exclude<SpeedProfileId, 'custom'>> = [
  'eco',
  'balanced',
  'high',
  'max',
];

export function SpeedControlPanel({
  isActive,
  profileId,
  activeProfile,
  customKbps,
  onToggleBoost,
  onSelectProfile,
  onChangeCustomKbps,
}: SpeedControlPanelProps) {
  const sliderValue =
    profileId === 'custom' ? customKbps : activeProfile.targetKbps || MAX_CUSTOM_KBPS;

  const sliderPercent = Math.round(
    ((sliderValue - MIN_CUSTOM_KBPS) / (MAX_CUSTOM_KBPS - MIN_CUSTOM_KBPS)) * 100
  );

  const displayTargetLabel =
    activeProfile.targetKbps === 0
      ? 'غير مقيدة (أقصى حد)'
      : activeProfile.targetKbps >= 1024
        ? `${(activeProfile.targetKbps / 1024).toFixed(2)} MB/s`
        : `${activeProfile.targetKbps} KB/s`;

  return (
    <section
      aria-label="التحكم في سرعة الشبكة وتفعيل الميزة"
      className="rounded-2xl border border-slate-800/90 bg-[#121922] p-5"
    >
      {/* Header + Quick Toggle Switch */}
      <div className="flex items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal className="h-4 w-4 text-emerald-400 shrink-0" />
          <div>
            <h2 className="font-display text-sm font-bold text-slate-100">
              تعديل سرعة الشبكة
            </h2>
            <p className="text-xs text-slate-400">{activeProfile.shortDescAr}</p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isActive}
          aria-label="تفعيل أو إيقاف تقوية الشبكة بسرعة"
          data-testid="quick-toggle-switch"
          onClick={() => onToggleBoost(!isActive)}
          className={`flex min-h-[44px] items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
            isActive
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
              : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600 hover:text-white'
          }`}
        >
          <span
            dir="ltr"
            aria-hidden="true"
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
              isActive ? 'bg-emerald-500' : 'bg-slate-600'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                isActive ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </span>
          <span>{isActive ? 'مفعّلة' : 'متوقفة'}</span>
        </button>
      </div>

      {/* Preset Segmented Modes */}
      <div className="mt-4">
        <span className="mb-2 block text-xs font-medium text-slate-400">
          مستويات تقوية الاتصال
        </span>
        <div
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
          role="group"
          aria-label="أوضاع سرعة الشبكة"
        >
          {PRESET_ORDER.map((id) => {
            const preset = PRESET_PROFILES[id];
            const selected = profileId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectProfile(id)}
                aria-pressed={selected}
                data-testid={`preset-${id}`}
                className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  selected
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-800 bg-[#0E141C] text-slate-300 hover:border-slate-700 hover:text-white'
                }`}
              >
                {preset.labelAr}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Target Speed Slider (explicit LTR track matching LTR tick labels) */}
      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between gap-2 text-xs">
          <label
            htmlFor="custom-speed-slider"
            className="flex items-center gap-1.5 font-medium text-slate-300"
          >
            <Gauge className="h-3.5 w-3.5 text-sky-400" />
            <span>ضبط السرعة يدوياً</span>
          </label>
          <span
            data-testid="target-speed-label"
            className="font-mono-num text-xs font-semibold text-emerald-400"
            dir="ltr"
          >
            {displayTargetLabel}
          </span>
        </div>

        <div dir="ltr" className="relative flex items-center">
          <input
            id="custom-speed-slider"
            type="range"
            min={MIN_CUSTOM_KBPS}
            max={MAX_CUSTOM_KBPS}
            step={64}
            value={sliderValue}
            onChange={(e) => onChangeCustomKbps(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, #10B981 0%, #10B981 ${sliderPercent}%, #1E293B ${sliderPercent}%, #1E293B 100%)`,
              height: '8px',
              borderRadius: '9999px',
            }}
            className="speed-slider w-full cursor-pointer"
          />
        </div>

        <div
          className="mt-2 flex justify-between text-[11px] font-mono-num text-slate-500"
          dir="ltr"
        >
          <span>64 KB/s</span>
          <span>512 KB/s</span>
          <span>1.0 MB/s</span>
          <span>2.0 MB/s</span>
        </div>
      </div>
    </section>
  );
}
